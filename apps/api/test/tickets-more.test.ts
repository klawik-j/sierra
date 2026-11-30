import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, day, signUp, startApp, stopApp, type Client } from "./helpers.js";

/** Farm A: owner, admin and two employees (`worker`, `helper`). Farm B: a different owner. */
let owner: Client, admin: Client, worker: Client, helper: Client, ownerB: Client;
let orgB: string, a: string, b: string;
let ids: { owner: string; admin: string; worker: string; helper: string };

before(async () => {
  await startApp();
  const farm = await signUp("tm-owner@example.com", "Olga Owner", "Ticket Farm");
  owner = farm.c;
  a = `/api/o/${farm.orgId}`;
  const ad = await addMember(owner, farm.orgId, "tm-admin@example.com", "Adam Admin", "admin");
  const wo = await addMember(owner, farm.orgId, "tm-worker@example.com", "Wanda Worker", "employee");
  const he = await addMember(owner, farm.orgId, "tm-helper@example.com", "Henry Helper", "employee");
  [admin, worker, helper] = [ad.c, wo.c, he.c];
  ids = { owner: farm.userId, admin: ad.userId, worker: wo.userId, helper: he.userId };
  const other = await signUp("tm-owner-b@example.com", "Bob Other", "Beta Farm");
  ownerB = other.c;
  orgB = other.orgId;
  b = `/api/o/${orgB}`;
});

after(stopApp);

/** Days no calendar has: 31 February, 29 February outside a leap year, month 13, day 0. */
const IMPOSSIBLE_DAYS = ["2026-02-31", "2027-02-29", "2026-04-31", "2026-13-01", "2026-01-00", "2026-99-99"];

type Category = { id: string; name: string; color: string };
type Activity = { entityType: string; entityId: string; entityLabel: string; actorId: string; action: string; data: Record<string, unknown>; createdAt: string };
const categories = async (c: Client = owner, base = a): Promise<Category[]> => (await c.ok("GET", `${base}/bootstrap`)).categories;
const ticket = (id: string, c: Client = owner) => c.ok("GET", `${a}/tickets/${id}`);
const newTicket = async (body: object, c: Client = owner) => (await c.ok("POST", `${a}/tickets`, body)).id as string;

describe("categories", () => {
  test("managers add, change and remove categories; employees cannot", async () => {
    const before = await categories();
    const { id } = await owner.ok("POST", `${a}/categories`, { name: "  Livestock ", color: "#AbCdEf" });
    assert.deepEqual(await categories(), [...before, { id, name: "Livestock", color: "#AbCdEf" }], "a new category goes to the end of the list");

    assert.deepEqual(await admin.ok("PATCH", `${a}/categories/${id}`, { name: "Animals", color: "#112233" }), { ok: true });
    assert.deepEqual(await categories(worker), [...before, { id, name: "Animals", color: "#112233" }]);

    for (const [body, path] of [[{ name: "", color: "#112233" }, "name"], [{ name: "x".repeat(61), color: "#112233" }, "name"], [{ name: "Red", color: "red" }, "color"], [{ name: "Short", color: "#123" }, "color"], [{ name: "No colour" }, "color"]] as [object, string][]) {
      for (const [method, url] of [["POST", `${a}/categories`], ["PATCH", `${a}/categories/${id}`]] as const) {
        const res = await owner.call(method, url, body);
        assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", [path]], `${method} ${JSON.stringify(body)}`);
      }
    }
    const unknown = await owner.call("PATCH", `${a}/categories/no-such-category`, { name: "Ghost", color: "#112233" });
    assert.deepEqual([unknown.status, unknown.body.error], [404, "not_found"]);
    for (const res of [await worker.call("POST", `${a}/categories`, { name: "Mine", color: "#112233" }), await worker.call("PATCH", `${a}/categories/${id}`, { name: "Mine", color: "#112233" }), await worker.call("DELETE", `${a}/categories/${id}`)]) {
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }
    assert.deepEqual(await categories(), [...before, { id, name: "Animals", color: "#112233" }]);

    // removing a category keeps its tickets, they just lose the category
    const used = await newTicket({ title: "Vaccinate the calves", categoryId: id });
    assert.equal((await ticket(used)).categoryId, id);
    assert.deepEqual(await admin.ok("DELETE", `${a}/categories/${id}`), { ok: true });
    assert.deepEqual(await categories(), before);
    assert.deepEqual([(await ticket(used)).categoryId, (await ticket(used)).title], [null, "Vaccinate the calves"]);
  });

  test("another farm's categories cannot be changed or removed", async () => {
    const theirs = await categories(ownerB, b);
    const patch = await owner.call("PATCH", `${a}/categories/${theirs[0].id}`, { name: "Taken over", color: "#000000" });
    assert.deepEqual([patch.status, patch.body.error], [404, "not_found"]);
    await owner.ok("DELETE", `${a}/categories/${theirs[0].id}`);
    assert.deepEqual(await categories(ownerB, b), theirs);
  });
});

describe("ticket fields", () => {
  test("a ticket's category must belong to the farm", async () => {
    const own = (await categories())[0].id;
    const foreign = (await categories(ownerB, b))[0].id;
    const before = (await owner.ok("GET", `${a}/tickets`)).length;
    for (const categoryId of [foreign, "no-such-category"]) {
      const res = await owner.call("POST", `${a}/tickets`, { title: "Wrong category", categoryId });
      assert.deepEqual([res.status, res.body.error], [400, "invalid_reference"], categoryId);
    }
    assert.equal((await owner.ok("GET", `${a}/tickets`)).length, before);

    const id = await newTicket({ title: "Right category", categoryId: own });
    assert.equal((await ticket(id)).categoryId, own);
    const patch = await owner.call("PATCH", `${a}/tickets/${id}`, { title: "Moved elsewhere", categoryId: foreign });
    assert.deepEqual([patch.status, patch.body.error], [400, "invalid_reference"]);
    assert.deepEqual([(await ticket(id)).categoryId, (await ticket(id)).title], [own, "Right category"], "a refused change changes nothing");
    await owner.ok("PATCH", `${a}/tickets/${id}`, { categoryId: null });
    assert.equal((await ticket(id)).categoryId, null);
  });

  test("a ticket created as done is completed from the start", async () => {
    const done = await ticket(await newTicket({ title: "Already fixed", status: "done" }));
    assert.equal(done.status, "done");
    assert.equal(typeof done.completedAt, "string");
    assert.ok(!Number.isNaN(Date.parse(done.completedAt)));
    for (const status of ["todo", "in_progress", "blocked", "cancelled"]) {
      const open = await ticket(await newTicket({ title: `Created as ${status}`, status }));
      assert.deepEqual([open.status, open.completedAt], [status, null]);
    }
    const listed = (await owner.ok("GET", `${a}/tickets`)).find((t: { id: string }) => t.id === done.id);
    assert.equal(listed.completedAt, done.completedAt);
    const defaults = await ticket(await newTicket({ title: "  Plain ticket  " }));
    assert.deepEqual(
      { title: defaults.title, status: defaults.status, priority: defaults.priority, reporterId: defaults.reporterId, assigneeIds: defaults.assigneeIds, labels: defaults.labels, description: defaults.description, dueDate: defaults.dueDate },
      { title: "Plain ticket", status: "todo", priority: "normal", reporterId: ids.owner, assigneeIds: [], labels: [], description: null, dueDate: null },
    );
  });

  test("editing a ticket logs which fields changed", async () => {
    const [first, second] = await categories();
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Baler", type: "baler" })).id;
    const contact = (await owner.ok("POST", `${a}/contacts`, { name: "Baler service" })).id;
    const { id, key } = await owner.ok("POST", `${a}/tickets`, { title: "Baler knots badly", description: "Left knotter", categoryId: first.id, labels: ["baler"], estimateMinutes: 60 });
    const edits = async () => (await ticket(id)).activity.filter((x: Activity) => x.action === "edited") as Activity[];
    const due = day(3);

    await admin.ok("PATCH", `${a}/tickets/${id}`, { title: "Baler knotter worn", description: "Both knotters", categoryId: second.id, estimateMinutes: 90, labels: ["baler", "urgent"], assetIds: [machine, machine], contactIds: [contact] });
    let logged = await edits();
    assert.equal(logged.length, 1);
    assert.deepEqual(logged[0].data, { fields: ["title", "description", "categoryId", "estimateMinutes", "labels", "assets", "contacts"] });
    assert.deepEqual([logged[0].actorId, logged[0].entityLabel, logged[0].entityType, logged[0].entityId], [ids.admin, `${key} Baler knotter worn`, "ticket", id]);
    const now = await ticket(id);
    assert.deepEqual(
      { title: now.title, description: now.description, categoryId: now.categoryId, estimateMinutes: now.estimateMinutes, labels: now.labels, assetIds: now.assetIds, contactIds: now.contactIds },
      { title: "Baler knotter worn", description: "Both knotters", categoryId: second.id, estimateMinutes: 90, labels: ["baler", "urgent"], assetIds: [machine], contactIds: [contact] },
    );

    // sending the same values again is not an edit; priority and due date have their own entries
    await owner.ok("PATCH", `${a}/tickets/${id}`, { title: "Baler knotter worn", labels: ["baler", "urgent"], estimateMinutes: 90 });
    await owner.ok("PATCH", `${a}/tickets/${id}`, { priority: "urgent", dueDate: due });
    assert.equal((await edits()).length, 1);
    const history = (await ticket(id)).activity as Activity[];
    assert.deepEqual(history.find((x) => x.action === "priority")?.data, { from: "normal", to: "urgent" });
    assert.deepEqual(history.find((x) => x.action === "due")?.data, { from: null, to: due });

    await owner.ok("PATCH", `${a}/tickets/${id}`, { description: "", assetIds: [] });
    logged = await edits();
    assert.equal(logged.length, 2);
    assert.ok(logged.some((x) => JSON.stringify(x.data) === JSON.stringify({ fields: ["description", "assets"] })));
    const cleared = await ticket(id);
    assert.deepEqual([cleared.description, cleared.assetIds, cleared.contactIds], [null, [], [contact]]);
  });

  test("only active members of the farm can be assigned; an employee may drop a ticket again", async () => {
    const gone = await addMember(owner, a.split("/").pop()!, "tm-gone@example.com", "Gus Gone", "employee");
    await owner.ok("PATCH", `${a}/members/${gone.userId}`, { active: false });
    const id = await newTicket({ title: "Who does this?", assigneeIds: [ids.worker] });
    for (const userId of [gone.userId, "no-such-user"]) {
      const create = await owner.call("POST", `${a}/tickets`, { title: "Assigned to nobody", assigneeIds: [userId] });
      assert.deepEqual([create.status, create.body.error], [400, "invalid_reference"], userId);
      const patch = await owner.call("PATCH", `${a}/tickets/${id}`, { assigneeIds: [ids.worker, userId] });
      assert.deepEqual([patch.status, patch.body.error], [400, "invalid_reference"], userId);
    }
    assert.deepEqual((await ticket(id)).assigneeIds, [ids.worker]);

    await worker.ok("PATCH", `${a}/tickets/${id}`, { status: "in_progress" });
    await worker.ok("PATCH", `${a}/tickets/${id}`, { assigneeIds: [] });
    assert.deepEqual((await ticket(id)).assigneeIds, []);
    assert.equal((await worker.call("PATCH", `${a}/tickets/${id}`, { status: "done" })).status, 403, "after dropping it they no longer work on it");
    const assigned = ((await ticket(id)).activity as Activity[]).filter((x) => x.action === "assigned").map((x) => x.data);
    assert.deepEqual(assigned, [{ added: [], removed: [ids.worker] }]);
  });

  test("an assignee listed twice is assigned once, when editing a ticket as when creating it", async () => {
    const id = await newTicket({ title: "Listed twice", assigneeIds: [ids.worker, ids.worker] });
    assert.deepEqual((await ticket(id)).assigneeIds, [ids.worker]);

    const edit = await owner.call("PATCH", `${a}/tickets/${id}`, { assigneeIds: [ids.helper, ids.worker, ids.helper] });
    assert.deepEqual([edit.status, edit.body], [200, { ok: true }]);
    assert.deepEqual((await ticket(id)).assigneeIds.sort(), [ids.helper, ids.worker].sort());
    const assigned = ((await ticket(id)).activity as Activity[]).filter((x) => x.action === "assigned").map((x) => x.data);
    assert.deepEqual(assigned, [{ added: [ids.helper], removed: [] }], "the history names the new person once");
    const told = (await helper.ok("GET", `${a}/notifications`)).filter((n: { type: string; ticketId: string }) => n.type === "assigned" && n.ticketId === id);
    assert.equal(told.length, 1, "and they are told once");

    // the same list again, still with the duplicate, changes nothing
    await owner.ok("PATCH", `${a}/tickets/${id}`, { assigneeIds: [ids.helper, ids.worker, ids.helper] });
    assert.deepEqual((await ticket(id)).assigneeIds.sort(), [ids.helper, ids.worker].sort());
    assert.equal(((await ticket(id)).activity as Activity[]).filter((x) => x.action === "assigned").length, 1);
  });

  test("a due date and the day of a time entry must be days that exist", async () => {
    const id = await newTicket({ title: "Dated job", dueDate: "2028-02-29" });
    const count = async () => (await owner.ok("GET", `${a}/tickets`)).length;
    const before = await count();
    for (const impossible of IMPOSSIBLE_DAYS) {
      for (const res of [await owner.call("POST", `${a}/tickets`, { title: "Due never", dueDate: impossible }), await owner.call("PATCH", `${a}/tickets/${id}`, { title: "Changed anyway", dueDate: impossible })]) {
        assert.deepEqual([res.status, res.body.error, res.body.issues?.map((i: { path: string }) => i.path)], [400, "validation", ["dueDate"]], impossible);
      }
      const logged = await owner.call("POST", `${a}/tickets/${id}/time`, { minutes: 30, date: impossible });
      assert.deepEqual([logged.status, logged.body.error, logged.body.issues?.map((i: { path: string }) => i.path)], [400, "validation", ["date"]], impossible);
    }
    assert.equal(await count(), before);
    const now = await ticket(id);
    assert.deepEqual([now.title, now.dueDate, now.timeLogs], ["Dated job", "2028-02-29", []], "29 February of a leap year is a day; nothing else was stored");
  });
});

describe("comments, checklist and time", () => {
  let id: string;
  before(async () => {
    id = await newTicket({ title: "Fence along the road", assigneeIds: [ids.worker], checklist: ["Buy posts", "Set posts"] });
  });

  test("a comment is removed by its author or a manager, nobody else", async () => {
    const mine = (await worker.ok("POST", `${a}/tickets/${id}/comments`, { body: "  Posts ordered " })).id;
    const second = (await worker.ok("POST", `${a}/tickets/${id}/comments`, { body: "Wire too" })).id;
    const owners = (await owner.ok("POST", `${a}/tickets/${id}/comments`, { body: "Thanks" })).id;
    const elsewhere = await newTicket({ title: "Another ticket" });
    assert.deepEqual((await ticket(id)).comments.map((c: { id: string; authorId: string; body: string }) => [c.id, c.authorId, c.body]).sort(), [[mine, ids.worker, "Posts ordered"], [second, ids.worker, "Wire too"], [owners, ids.owner, "Thanks"]].sort());

    for (const [c, comment] of [[helper, mine], [worker, owners]] as [Client, string][]) {
      const res = await c.call("DELETE", `${a}/tickets/${id}/comments/${comment}`);
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }
    for (const url of [`${a}/tickets/${id}/comments/no-such-comment`, `${a}/tickets/${elsewhere}/comments/${mine}`, `${a}/tickets/no-such-ticket/comments/${mine}`]) {
      const res = await owner.call("DELETE", url);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], url);
    }
    assert.equal((await ticket(id)).commentCount, 3);

    await worker.ok("DELETE", `${a}/tickets/${id}/comments/${mine}`);
    await admin.ok("DELETE", `${a}/tickets/${id}/comments/${second}`);
    const left = await ticket(id);
    assert.deepEqual([left.comments.map((c: { id: string }) => c.id), left.commentCount], [[owners], 1]);
    const empty = await worker.call("POST", `${a}/tickets/${id}/comments`, { body: "   " });
    assert.deepEqual([empty.status, empty.body.error, empty.body.issues[0].path], [400, "validation", "body"]);
  });

  test("checklist items are added, changed and removed only by people who may work on the ticket", async () => {
    const [buy, set] = (await ticket(id)).checklist;
    assert.deepEqual([[buy.text, buy.position, buy.done], [set.text, set.position, set.done]], [["Buy posts", 0, false], ["Set posts", 1, false]]);
    for (const res of [await helper.call("POST", `${a}/tickets/${id}/checklist`, { text: "Paint" }), await helper.call("PATCH", `${a}/tickets/${id}/checklist/${buy.id}`, { done: true }), await helper.call("DELETE", `${a}/tickets/${id}/checklist/${buy.id}`)]) {
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }

    const wire = (await worker.ok("POST", `${a}/tickets/${id}/checklist`, { text: " Stretch wire " })).id;
    await worker.ok("PATCH", `${a}/tickets/${id}/checklist/${buy.id}`, { text: "Buy 40 posts", done: true });
    await worker.ok("PATCH", `${a}/tickets/${id}/checklist/${set.id}`, {});
    const missing = await worker.call("PATCH", `${a}/tickets/${id}/checklist/no-such-item`, { done: true });
    assert.deepEqual([missing.status, missing.body.error], [404, "not_found"]);
    const blank = await worker.call("POST", `${a}/tickets/${id}/checklist`, { text: "" });
    assert.deepEqual([blank.status, blank.body.error], [400, "validation"]);
    let t = await ticket(id);
    assert.deepEqual(t.checklist.map((c: { id: string; text: string; done: boolean; position: number }) => [c.id, c.text, c.done, c.position]), [[buy.id, "Buy 40 posts", true, 0], [set.id, "Set posts", false, 1], [wire, "Stretch wire", false, 2]]);
    assert.deepEqual([t.checklistTotal, t.checklistDone], [3, 1]);

    await worker.ok("DELETE", `${a}/tickets/${id}/checklist/${buy.id}`);
    await admin.ok("DELETE", `${a}/tickets/${id}/checklist/${set.id}`);
    t = await ticket(id);
    assert.deepEqual([t.checklist.map((c: { id: string }) => c.id), t.checklistTotal, t.checklistDone], [[wire], 1, 0]);
    const next = (await worker.ok("POST", `${a}/tickets/${id}/checklist`, { text: "Hang the gate" })).id;
    assert.deepEqual((await ticket(id)).checklist.map((c: { id: string }) => c.id), [wire, next], "a new item goes to the end");
  });

  test("a time entry is removed by the person who logged it or a manager", async () => {
    const [yesterday, today] = [day(-1), day(0)];
    const first = (await worker.ok("POST", `${a}/tickets/${id}/time`, { minutes: 30, date: yesterday, note: " digging " })).id;
    const second = (await worker.ok("POST", `${a}/tickets/${id}/time`, { minutes: 20, date: today })).id;
    const owners = (await owner.ok("POST", `${a}/tickets/${id}/time`, { minutes: 15, date: today })).id;
    const elsewhere = await newTicket({ title: "Yet another ticket" });
    let t = await ticket(id);
    assert.equal(t.spentMinutes, 65);
    assert.deepEqual(t.timeLogs.find((l: { id: string }) => l.id === first), { id: first, userId: ids.worker, minutes: 30, date: yesterday, note: "digging", createdAt: t.timeLogs.find((l: { id: string }) => l.id === first).createdAt });

    for (const [c, entry] of [[helper, first], [worker, owners]] as [Client, string][]) {
      const res = await c.call("DELETE", `${a}/tickets/${id}/time/${entry}`);
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }
    for (const url of [`${a}/tickets/${id}/time/no-such-entry`, `${a}/tickets/${elsewhere}/time/${first}`]) {
      const res = await owner.call("DELETE", url);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], url);
    }
    for (const body of [{ minutes: 0, date: today }, { minutes: 24 * 60 + 1, date: today }, { minutes: 1.5, date: today }, { minutes: 10, date: "yesterday" }, { minutes: 10 }]) {
      const res = await worker.call("POST", `${a}/tickets/${id}/time`, body);
      assert.deepEqual([res.status, res.body.error], [400, "validation"], JSON.stringify(body));
    }
    assert.equal((await ticket(id)).spentMinutes, 65);

    await worker.ok("DELETE", `${a}/tickets/${id}/time/${first}`);
    assert.equal((await ticket(id)).spentMinutes, 35);
    await admin.ok("DELETE", `${a}/tickets/${id}/time/${second}`);
    t = await ticket(id);
    assert.deepEqual([t.spentMinutes, t.timeLogs.map((l: { id: string }) => l.id)], [15, [owners]]);
    assert.equal((await owner.ok("GET", `${a}/tickets`)).find((x: { id: string }) => x.id === id).spentMinutes, 15);
    const mine = await worker.ok("GET", `${a}/worktime?from=${yesterday}&to=${today}`);
    assert.deepEqual(mine.ticketTime.filter((x: { ticketId: string }) => x.ticketId === id), [], "removed time is gone from the time sheet too");
  });
});
