import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, png, signUp, startApp, stopApp, upload, type Client } from "./helpers.js";

/** Farm A: owner and two employees (`worker` writes the notes, `helper` reads them). Farm B: a different owner. */
let owner: Client, worker: Client, helper: Client, ownerB: Client;
let orgA: string, a: string, b: string, workerId: string;

before(async () => {
  await startApp();
  const farm = await signUp("cn-owner@example.com", "Olga Owner", "Contact Farm");
  owner = farm.c;
  orgA = farm.orgId;
  a = `/api/o/${orgA}`;
  const wo = await addMember(owner, farm.orgId, "cn-worker@example.com", "Wanda Worker", "employee");
  worker = wo.c;
  workerId = wo.userId;
  helper = (await addMember(owner, farm.orgId, "cn-helper@example.com", "Henry Helper", "employee")).c;
  const other = await signUp("cn-owner-b@example.com", "Bob Other", "Beta Farm");
  ownerB = other.c;
  b = `/api/o/${other.orgId}`;
});

after(stopApp);

type Note = { id: string; authorId: string; title: string | null; body: string; shared: boolean; ticketId: string | null; assetId: string | null; contactId: string | null; files: object[] };
const note = async (id: string, c: Client = worker): Promise<Note | undefined> => (await c.ok("GET", `${a}/notes`)).find((n: Note) => n.id === id);

describe("notes", () => {
  test("private notes stay private, shared notes are visible, convert makes a ticket", async () => {
    const priv = (await worker.ok("POST", `${a}/notes`, { title: "Private", body: "my own" })).id;
    const shared = (await worker.ok("POST", `${a}/notes`, { body: "Tractor makes a noise\nat high revs", shared: true })).id;
    const photo = await upload(worker, orgA, { ownerType: "note", ownerId: shared }, { name: "n.png", type: "image/png", data: await png() });
    assert.equal(photo.status, 200);

    const ownerSees = (await owner.ok("GET", `${a}/notes`)).map((n: { id: string }) => n.id);
    assert.ok(ownerSees.includes(shared));
    assert.ok(!ownerSees.includes(priv));
    assert.equal((await owner.call("PATCH", `${a}/notes/${priv}`, { body: "x" })).status, 404);
    assert.equal((await owner.call("PATCH", `${a}/notes/${shared}`, { body: "x" })).status, 403);
    assert.equal((await owner.call("DELETE", `${a}/notes/${shared}`)).status, 403);
    assert.equal((await owner.call("GET", `${a}/files/${photo.body.id}/thumb`)).status, 200);
    assert.equal((await upload(owner, orgA, { ownerType: "note", ownerId: priv }, { name: "n.png", type: "image/png", data: await png() })).status, 404);

    const { id: ticketId } = await worker.ok("POST", `${a}/notes/${shared}/convert`);
    const ticket = await worker.ok("GET", `${a}/tickets/${ticketId}`);
    assert.equal(ticket.title, "Tractor makes a noise");
    assert.equal(ticket.description, "Tractor makes a noise\nat high revs");
    assert.equal(ticket.reporterId, workerId);
    assert.equal(ticket.files.length, 1, "photos move to the ticket");
    const note = (await worker.ok("GET", `${a}/notes`)).find((n: { id: string }) => n.id === shared);
    assert.equal(note.ticketId, ticketId);
    assert.equal(note.files.length, 0);

    await worker.ok("DELETE", `${a}/notes/${priv}`);
    assert.ok(!(await worker.ok("GET", `${a}/notes`)).some((n: { id: string }) => n.id === priv));
  });

  test("an author updates their own note: title, text and sharing", async () => {
    const { id } = await worker.ok("POST", `${a}/notes`, { title: " Shopping ", body: " Grease\nHydraulic oil " });
    const { createdAt, updatedAt, ...created } = (await note(id)) as Note & { createdAt: string; updatedAt: string };
    assert.deepEqual(created, { id, authorId: workerId, title: "Shopping", body: "Grease\nHydraulic oil", shared: false, ticketId: null, assetId: null, contactId: null, files: [] });
    assert.ok(!Number.isNaN(Date.parse(createdAt)) && !Number.isNaN(Date.parse(updatedAt)));
    assert.equal(await note(id, owner), undefined, "a private note is invisible to everyone else");

    assert.deepEqual(await worker.ok("PATCH", `${a}/notes/${id}`, { shared: true }), { ok: true });
    for (const reader of [owner, helper]) {
      const seen = await note(id, reader);
      assert.deepEqual([seen?.title, seen?.body, seen?.shared, seen?.authorId], ["Shopping", "Grease\nHydraulic oil", true, workerId]);
    }
    await worker.ok("PATCH", `${a}/notes/${id}`, { title: "", body: "Grease only" });
    assert.deepEqual([(await note(id, owner))?.title, (await note(id, owner))?.body, (await note(id, owner))?.shared], [null, "Grease only", true]);
    await worker.ok("PATCH", `${a}/notes/${id}`, {});
    await worker.ok("PATCH", `${a}/notes/${id}`, { title: "Shopping list", shared: false });
    assert.equal(await note(id, owner), undefined, "unsharing hides it again");
    assert.deepEqual([(await note(id))?.title, (await note(id))?.body, (await note(id))?.shared], ["Shopping list", "Grease only", false]);

    for (const [body, path] of [[{ body: "x".repeat(20001) }, "body"], [{ shared: "yes" }, "shared"], [{ title: "x".repeat(201) }, "title"]] as [object, string][]) {
      const res = await worker.call("PATCH", `${a}/notes/${id}`, { body: "Changed anyway", ...body });
      assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", [path]], path);
    }
    const unknown = await worker.call("PATCH", `${a}/notes/no-such-note`, { body: "x" });
    assert.deepEqual([unknown.status, unknown.body.error], [404, "not_found"]);
    assert.equal((await note(id))?.body, "Grease only");
  });

  test("a note can be linked to a machine, a ticket and a contact of the farm", async () => {
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Seeder", type: "seeder" })).id;
    const person = (await owner.ok("POST", `${a}/contacts`, { name: "Seed supplier" })).id;
    const ticket = (await owner.ok("POST", `${a}/tickets`, { title: "Calibrate the seeder" })).id;
    const hidden = (await owner.ok("POST", `${a}/tickets`, { title: "Not for employees" })).id;
    const foreign = (await ownerB.ok("POST", `${b}/contacts`, { name: "Their supplier" })).id;

    const { id } = await worker.ok("POST", `${a}/notes`, { body: "Seed rate was too high", assetId: machine });
    assert.deepEqual([(await note(id))?.assetId, (await note(id))?.ticketId, (await note(id))?.contactId], [machine, null, null]);
    await worker.ok("PATCH", `${a}/notes/${id}`, { ticketId: ticket, contactId: person });
    assert.deepEqual([(await note(id))?.assetId, (await note(id))?.ticketId, (await note(id))?.contactId], [machine, ticket, person]);

    const refusals: [object, number, string][] = [
      [{ assetId: "no-such-asset" }, 400, "invalid_reference"],
      [{ contactId: foreign }, 400, "invalid_reference"],
      [{ contactId: "no-such-contact" }, 400, "invalid_reference"],
      [{ ticketId: "no-such-ticket" }, 404, "not_found"],
    ];
    for (const [link, status, error] of refusals) {
      for (const res of [await worker.call("PATCH", `${a}/notes/${id}`, { body: "Changed anyway", ...link }), await worker.call("POST", `${a}/notes`, { body: "Linked to nothing", ...link })]) {
        assert.deepEqual([res.status, res.body.error], [status, error], JSON.stringify(link));
      }
    }
    await owner.ok("PATCH", a, { settings: { employeesSeeAllTickets: false, employeesCreateTickets: true } });
    try {
      const res = await worker.call("PATCH", `${a}/notes/${id}`, { ticketId: hidden });
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], "a ticket the author cannot see cannot be linked");
    } finally {
      await owner.ok("PATCH", a, { settings: { employeesSeeAllTickets: true, employeesCreateTickets: true } });
    }
    const still = await note(id);
    assert.deepEqual([still?.body, still?.assetId, still?.ticketId, still?.contactId], ["Seed rate was too high", machine, ticket, person]);
    assert.ok(!(await worker.ok("GET", `${a}/notes`)).some((n: Note) => n.body === "Linked to nothing"));

    await worker.ok("PATCH", `${a}/notes/${id}`, { assetId: null, ticketId: null, contactId: null });
    assert.deepEqual([(await note(id))?.assetId, (await note(id))?.ticketId, (await note(id))?.contactId], [null, null, null]);
  });

  test("converting a note makes a ticket from its title, text and machine", async () => {
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Plough", type: "plough" })).id;
    const { id } = await worker.ok("POST", `${a}/notes`, { title: "Plough share worn", body: "Left share is down to the frog.\nOrder two.", assetId: machine });
    const made = await worker.ok("POST", `${a}/notes/${id}/convert`);
    assert.match(made.key, /^CON-\d+$/);
    const ticket = await owner.ok("GET", `${a}/tickets/${made.id}`);
    assert.deepEqual(
      { key: ticket.key, title: ticket.title, description: ticket.description, status: ticket.status, priority: ticket.priority, reporterId: ticket.reporterId, assigneeIds: ticket.assigneeIds, assetIds: ticket.assetIds },
      { key: made.key, title: "Plough share worn", description: "Left share is down to the frog.\nOrder two.", status: "todo", priority: "normal", reporterId: workerId, assigneeIds: [], assetIds: [machine] },
    );
    assert.deepEqual(ticket.activity.map((x: { action: string; actorId: string; data: object; entityLabel: string }) => [x.action, x.actorId, x.data, x.entityLabel]), [["created", workerId, { fromNote: true }, `${made.key} Plough share worn`]]);
    const converted = await note(id);
    assert.deepEqual([converted?.ticketId, converted?.title, converted?.assetId], [made.id, "Plough share worn", machine], "the note stays and points at its ticket");
  });

  test("a note without a title uses its first line, cut to 200 characters; an empty note becomes a ticket called Note", async () => {
    const line = "Long line ".repeat(30).trim();
    const long = (await worker.ok("POST", `${a}/notes`, { body: `\n\n  ${line}\nsecond line` })).id;
    const fromLong = await owner.ok("GET", `${a}/tickets/${(await worker.ok("POST", `${a}/notes/${long}/convert`)).id}`);
    assert.equal(fromLong.title, line.slice(0, 200));
    assert.equal(fromLong.title.length, 200);
    assert.equal(fromLong.description, `${line}\nsecond line`);

    const empty = (await worker.ok("POST", `${a}/notes`, {})).id;
    const fromEmpty = await owner.ok("GET", `${a}/tickets/${(await worker.ok("POST", `${a}/notes/${empty}/convert`)).id}`);
    assert.deepEqual([fromEmpty.title, fromEmpty.description, fromEmpty.assetIds], ["Note", null, []]);
  });

  test("only the author converts a note, and only while they may report tickets", async () => {
    const shared = (await worker.ok("POST", `${a}/notes`, { body: "Shared idea", shared: true })).id;
    const secret = (await worker.ok("POST", `${a}/notes`, { body: "Private idea" })).id;
    const count = async () => (await owner.ok("GET", `${a}/tickets`)).length;
    const before = await count();

    for (const [c, id, status, error] of [[owner, shared, 403, "forbidden"], [helper, shared, 403, "forbidden"], [owner, secret, 404, "not_found"], [worker, "no-such-note", 404, "not_found"]] as [Client, string, number, string][]) {
      const res = await c.call("POST", `${a}/notes/${id}/convert`);
      assert.deepEqual([res.status, res.body.error], [status, error]);
    }
    await owner.ok("PATCH", a, { settings: { employeesSeeAllTickets: true, employeesCreateTickets: false } });
    try {
      const res = await worker.call("POST", `${a}/notes/${secret}/convert`);
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    } finally {
      await owner.ok("PATCH", a, { settings: { employeesSeeAllTickets: true, employeesCreateTickets: true } });
    }
    assert.equal(await count(), before, "no ticket was created by any refused attempt");
    assert.deepEqual([(await note(shared))?.ticketId, (await note(secret))?.ticketId], [null, null]);

    const made = await worker.ok("POST", `${a}/notes/${secret}/convert`);
    assert.equal(await count(), before + 1);
    assert.equal((await note(secret))?.ticketId, made.id);
    assert.equal((await owner.ok("GET", `${a}/tickets/${made.id}`)).title, "Private idea");
  });

  test("converting a note that already has a ticket returns that ticket instead of making another", async () => {
    const count = async () => (await owner.ok("GET", `${a}/tickets`)).length;
    const before = await count();

    const twice = (await worker.ok("POST", `${a}/notes`, { title: "Gate hinge loose", body: "North paddock" })).id;
    const first = await worker.ok("POST", `${a}/notes/${twice}/convert`);
    const second = await worker.call("POST", `${a}/notes/${twice}/convert`);
    assert.deepEqual([second.status, second.body], [200, first], "the second answer is the first ticket");
    assert.equal(await count(), before + 1);
    assert.equal((await note(twice))?.ticketId, first.id);
    assert.equal((await owner.ok("GET", `${a}/tickets/${first.id}`)).activity.length, 1, "the ticket is not touched by the second call");

    // a double tap: both requests are on their way before either has answered
    const tapped = (await worker.ok("POST", `${a}/notes`, { body: "Trough leaks" })).id;
    const [one, other] = await Promise.all([worker.ok("POST", `${a}/notes/${tapped}/convert`), worker.ok("POST", `${a}/notes/${tapped}/convert`)]);
    assert.deepEqual(one, other);
    assert.equal(await count(), before + 2);
    assert.equal((await note(tapped))?.ticketId, one.id);

    // a note that was linked to a ticket by hand is not converted either
    const existing = await owner.ok("POST", `${a}/tickets`, { title: "Service the mower" });
    const linked = (await worker.ok("POST", `${a}/notes`, { body: "Mower blades are blunt", ticketId: existing.id })).id;
    assert.deepEqual(await worker.ok("POST", `${a}/notes/${linked}/convert`), { id: existing.id, key: existing.key });
    assert.equal(await count(), before + 3);
    assert.equal((await note(linked))?.ticketId, existing.id);

    // the ticket is only handed back to someone who may see it
    await owner.ok("PATCH", a, { settings: { employeesSeeAllTickets: false, employeesCreateTickets: true } });
    try {
      const res = await worker.call("POST", `${a}/notes/${linked}/convert`);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"]);
      assert.deepEqual(await worker.ok("POST", `${a}/notes/${twice}/convert`), first, "their own ticket they still see");
    } finally {
      await owner.ok("PATCH", a, { settings: { employeesSeeAllTickets: true, employeesCreateTickets: true } });
    }
    assert.equal(await count(), before + 3);
    assert.equal((await note(linked))?.ticketId, existing.id);
  });

  test("a note whose ticket was deleted is converted into a new ticket", async () => {
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Harrow", type: "other" })).id;
    const id = (await worker.ok("POST", `${a}/notes`, { title: "Harrow tine bent", body: "Third from the left", assetId: machine })).id;
    const first = await worker.ok("POST", `${a}/notes/${id}/convert`);
    await owner.ok("DELETE", `${a}/tickets/${first.id}`);

    const second = await worker.ok("POST", `${a}/notes/${id}/convert`);
    assert.notEqual(second.id, first.id);
    assert.notEqual(second.key, first.key);
    assert.equal((await note(id))?.ticketId, second.id, "the note points at the new ticket");
    const ticket = await owner.ok("GET", `${a}/tickets/${second.id}`);
    assert.deepEqual(
      { key: ticket.key, title: ticket.title, description: ticket.description, reporterId: ticket.reporterId, assetIds: ticket.assetIds, activity: ticket.activity.map((x: { action: string; data: object }) => [x.action, x.data]) },
      { key: second.key, title: "Harrow tine bent", description: "Third from the left", reporterId: workerId, assetIds: [machine], activity: [["created", { fromNote: true }]] },
    );
    assert.equal((await owner.call("GET", `${a}/tickets/${first.id}`)).status, 404, "the deleted ticket stays deleted");
    assert.deepEqual(await worker.ok("POST", `${a}/notes/${id}/convert`), second, "and from here on the new ticket is returned");
  });
});
