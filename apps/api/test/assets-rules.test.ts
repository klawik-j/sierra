import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, png, signUp, startApp, stopApp, upload, type Client } from "./helpers.js";

/** Farm A: owner, admin and two employees (`worker`, `helper`). Farm B: a different owner. */
let owner: Client, admin: Client, worker: Client, helper: Client, ownerB: Client;
let orgA: string, orgB: string, a: string;
let ids: { owner: string; admin: string; worker: string; helper: string };
const PDF = Buffer.from("%PDF-1.4\n");

before(async () => {
  await startApp();
  const farm = await signUp("as-owner@example.com", "Olga Owner", "Asset Farm");
  owner = farm.c;
  orgA = farm.orgId;
  a = `/api/o/${orgA}`;
  const ad = await addMember(owner, orgA, "as-admin@example.com", "Adam Admin", "admin");
  const wo = await addMember(owner, orgA, "as-worker@example.com", "Wanda Worker", "employee");
  const he = await addMember(owner, orgA, "as-helper@example.com", "Henry Helper", "employee");
  [admin, worker, helper] = [ad.c, wo.c, he.c];
  ids = { owner: farm.userId, admin: ad.userId, worker: wo.userId, helper: he.userId };
  const other = await signUp("as-owner-b@example.com", "Bob Other", "Beta Farm");
  ownerB = other.c;
  orgB = other.orgId;
});

after(stopApp);

const machine = async (name: string, extra: object = {}) => (await owner.ok("POST", `${a}/assets`, { kind: "machine", name, type: "tractor", ...extra })).id as string;
const asset = (id: string, c: Client = owner) => c.ok("GET", `${a}/assets/${id}`);
const listed = async (id: string, c: Client = owner) => (await c.ok("GET", `${a}/assets`)).find((x: { id: string }) => x.id === id);
const photo = async (ownerType: string, ownerId: string, name = "photo.png") => {
  const res = await upload(owner, orgA, { ownerType, ownerId }, { name, type: "image/png", data: await png() });
  assert.equal(res.status, 200);
  return res.body.id as string;
};

describe("cover photo", () => {
  test("the first photo becomes the cover; a manager can choose another photo of the same asset", async () => {
    const id = await machine("Cover tractor");
    const elsewhere = await machine("Other tractor");
    assert.equal((await asset(id)).coverFileId, null);
    const doc = await upload(owner, orgA, { ownerType: "asset", ownerId: id, tag: "document" }, { name: "manual.pdf", type: "application/pdf", data: PDF });
    assert.equal((await asset(id)).coverFileId, null, "a document is not a cover");
    const first = await photo("asset", id);
    const second = await photo("asset", id);
    const foreign = await photo("asset", elsewhere);
    const onTicket = await photo("ticket", (await owner.ok("POST", `${a}/tickets`, { title: "Ticket with a photo" })).id);
    assert.equal((await asset(id)).coverFileId, first, "later photos do not replace the cover");

    for (const [body, why] of [[{ fileId: foreign }, "photo of another asset"], [{ fileId: onTicket }, "photo of a ticket"], [{ fileId: "no-such-file" }, "unknown file"], [{}, "no file"], [undefined, "no body"]] as [object | undefined, string][]) {
      const res = await admin.call("POST", `${a}/assets/${id}/cover`, body);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], why);
    }
    const byEmployee = await worker.call("POST", `${a}/assets/${id}/cover`, { fileId: second });
    assert.deepEqual([byEmployee.status, byEmployee.body.error], [403, "forbidden"]);
    assert.equal((await owner.call("POST", `${a}/assets/no-such-asset/cover`, { fileId: second })).status, 404);
    assert.equal((await asset(id)).coverFileId, first);

    assert.deepEqual(await admin.ok("POST", `${a}/assets/${id}/cover`, { fileId: second }), { ok: true });
    assert.equal((await asset(id)).coverFileId, second);
    assert.equal((await listed(id, worker)).coverFileId, second);
    assert.equal((await asset(elsewhere)).coverFileId, foreign);

    // removing photos: the cover only moves when the cover itself goes
    await owner.ok("DELETE", `${a}/files/${first}`);
    assert.equal((await asset(id)).coverFileId, second);
    const third = await photo("asset", id);
    await owner.ok("DELETE", `${a}/files/${second}`);
    assert.equal((await asset(id)).coverFileId, third, "the remaining photo takes over");
    await owner.ok("DELETE", `${a}/files/${third}`);
    const bare = await asset(id);
    assert.deepEqual([bare.coverFileId, bare.files.map((f: { id: string }) => f.id)], [null, [doc.body.id]]);
  });
});

describe("meter readings", () => {
  test("a reading is removed by the person who recorded it or a manager, nobody else", async () => {
    const id = await machine("Metered tractor");
    const elsewhere = await machine("Unmetered tractor");
    const older = (await worker.ok("POST", `${a}/assets/${id}/readings`, { kind: "hours", value: 100, recordedAt: "2030-01-10", note: " after service " })).id;
    const newer = (await worker.ok("POST", `${a}/assets/${id}/readings`, { kind: "hours", value: 150.5, recordedAt: "2030-02-10" })).id;
    const late = (await worker.ok("POST", `${a}/assets/${id}/readings`, { kind: "hours", value: 90, recordedAt: "2029-12-01" })).id;
    const km = (await owner.ok("POST", `${a}/assets/${id}/readings`, { kind: "km", value: 2000, recordedAt: "2030-01-05" })).id;
    let detail = await asset(id);
    assert.deepEqual([detail.hours, detail.km], [150.5, 2000], "the latest reading by date counts, not the one typed in last");
    assert.deepEqual(detail.readings.find((r: { id: string }) => r.id === older), { id: older, kind: "hours", value: 100, recordedAt: "2030-01-10", recordedBy: ids.worker, note: "after service" });
    assert.deepEqual(detail.readings.map((r: { id: string }) => r.id), [newer, older, km, late], "newest date first");

    for (const [c, reading] of [[helper, newer], [worker, km]] as [Client, string][]) {
      const res = await c.call("DELETE", `${a}/assets/${id}/readings/${reading}`);
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }
    for (const url of [`${a}/assets/${id}/readings/no-such-reading`, `${a}/assets/${elsewhere}/readings/${newer}`, `/api/o/${orgB}/assets/${id}/readings/${newer}`]) {
      const res = await (url.includes(orgB) ? ownerB : owner).call("DELETE", url);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], url);
    }
    assert.equal((await asset(id)).readings.length, 4);

    assert.deepEqual(await worker.ok("DELETE", `${a}/assets/${id}/readings/${newer}`), { ok: true });
    detail = await asset(id);
    assert.deepEqual([detail.hours, detail.km, detail.readings.length], [100, 2000, 3], "the previous reading is the latest again");
    assert.equal((await listed(id)).hours, 100);
    await admin.ok("DELETE", `${a}/assets/${id}/readings/${older}`);
    await admin.ok("DELETE", `${a}/assets/${id}/readings/${late}`);
    detail = await asset(id);
    assert.deepEqual([detail.hours, detail.km, detail.readings.map((r: { id: string }) => r.id)], [null, 2000, [km]]);
    assert.deepEqual([(await listed(id)).hours, (await listed(id)).km], [null, 2000]);
  });

  test("a reading needs a kind, a value that is not negative and a date", async () => {
    const id = await machine("Validated tractor");
    for (const [body, path] of [[{ kind: "miles", value: 1, recordedAt: "2030-01-01" }, "kind"], [{ kind: "hours", value: -1, recordedAt: "2030-01-01" }, "value"], [{ kind: "hours", value: "12", recordedAt: "2030-01-01" }, "value"], [{ kind: "hours", value: 1, recordedAt: "1 Jan" }, "recordedAt"], [{ kind: "hours", value: 1 }, "recordedAt"]] as [object, string][]) {
      const res = await worker.call("POST", `${a}/assets/${id}/readings`, body);
      assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", [path]], JSON.stringify(body));
    }
    const unknown = await worker.call("POST", `${a}/assets/no-such-asset/readings`, { kind: "hours", value: 1, recordedAt: "2030-01-01" });
    assert.deepEqual([unknown.status, unknown.body.error], [404, "not_found"]);
    assert.deepEqual((await asset(id)).readings, []);
    await worker.ok("POST", `${a}/assets/${id}/readings`, { kind: "hours", value: 0, recordedAt: "2030-01-01" });
    assert.equal((await asset(id)).hours, 0);
  });

  test("a deadline and the day of a reading must be days that exist", async () => {
    const id = await machine("Dated tractor", { details: { inspectionDue: "2028-02-29" } });
    const count = async () => (await owner.ok("GET", `${a}/assets`)).length;
    const before = await count();
    for (const impossible of ["2026-02-31", "2027-02-29", "2026-04-31", "2026-13-01", "2026-01-00", "2026-99-99"]) {
      for (const field of ["inspectionDue", "insuranceDue", "serviceDue"]) {
        for (const res of [await owner.call("POST", `${a}/assets`, { kind: "machine", name: "Due never", type: "tractor", details: { [field]: impossible } }), await owner.call("PATCH", `${a}/assets/${id}`, { name: "Changed anyway", details: { [field]: impossible } })]) {
          assert.deepEqual([res.status, res.body.error, res.body.issues?.map((i: { path: string }) => i.path)], [400, "validation", [`details.${field}`]], `${field} ${impossible}`);
        }
      }
      const reading = await worker.call("POST", `${a}/assets/${id}/readings`, { kind: "hours", value: 5, recordedAt: impossible });
      assert.deepEqual([reading.status, reading.body.error, reading.body.issues?.map((i: { path: string }) => i.path)], [400, "validation", ["recordedAt"]], impossible);
    }
    assert.equal(await count(), before);
    const now = await asset(id);
    assert.deepEqual([now.name, now.details.inspectionDue, now.details.insuranceDue, now.readings], ["Dated tractor", "2028-02-29", null, []], "29 February of a leap year is a day; nothing else was stored");
  });
});

describe("contacts of an asset", () => {
  test("a contact is linked once, its role can change, and a manager unlinks it", async () => {
    const id = await machine("Serviced tractor");
    const contact = (await owner.ok("POST", `${a}/contacts`, { name: "Mobile mechanic" })).id;
    const contactAssets = async () => (await owner.ok("GET", `${a}/contacts`)).find((c: { id: string }) => c.id === contact).assets;

    await admin.ok("PUT", `${a}/assets/${id}/contacts/${contact}`, { role: " Mechanic " });
    await admin.ok("PUT", `${a}/assets/${id}/contacts/${contact}`, { role: "Mechanic and dealer" });
    assert.deepEqual((await asset(id)).contacts, [{ contactId: contact, role: "Mechanic and dealer" }]);
    await admin.ok("PUT", `${a}/assets/${id}/contacts/${contact}`);
    assert.deepEqual((await asset(id, worker)).contacts, [{ contactId: contact, role: null }], "the role is optional");
    assert.deepEqual(await contactAssets(), [{ assetId: id, role: null }]);

    for (const res of [await worker.call("PUT", `${a}/assets/${id}/contacts/${contact}`, { role: "Mine" }), await worker.call("DELETE", `${a}/assets/${id}/contacts/${contact}`)]) {
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }
    for (const url of [`${a}/assets/${id}/contacts/no-such-contact`, `${a}/assets/no-such-asset/contacts/${contact}`]) {
      const res = await owner.call("PUT", url, { role: "x" });
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], url);
    }
    await ownerB.ok("DELETE", `/api/o/${orgB}/assets/${id}/contacts/${contact}`);
    assert.deepEqual((await asset(id)).contacts, [{ contactId: contact, role: null }], "neither an employee nor another farm can unlink it");

    assert.deepEqual(await admin.ok("DELETE", `${a}/assets/${id}/contacts/${contact}`), { ok: true });
    assert.deepEqual((await asset(id)).contacts, []);
    assert.deepEqual(await contactAssets(), []);
    assert.ok((await owner.ok("GET", `${a}/contacts`)).some((c: { id: string }) => c.id === contact), "the contact itself stays");
  });
});

describe("asset structure", () => {
  test("an asset can be placed inside another one, but not inside itself or something that does not exist", async () => {
    const yard = (await owner.ok("POST", `${a}/assets`, { kind: "building", name: "Machine yard", type: "garage" })).id;
    const shed = (await owner.ok("POST", `${a}/assets`, { kind: "building", name: "Tool shed", type: "workshop" })).id;
    const retired = await machine("Scrapped tractor");
    await owner.ok("DELETE", `${a}/assets/${retired}`);
    const foreign = (await ownerB.ok("POST", `/api/o/${orgB}/assets`, { kind: "building", name: "Their barn", type: "barn" })).id;

    const id = await machine("Parked tractor", { parentId: yard });
    assert.equal((await asset(id)).parentId, yard);
    assert.equal((await listed(id)).parentId, yard);
    assert.equal((await asset(yard)).parentId, null);

    await admin.ok("PATCH", `${a}/assets/${id}`, { parentId: shed });
    assert.equal((await asset(id)).parentId, shed);
    const self = await admin.call("PATCH", `${a}/assets/${id}`, { parentId: id });
    assert.deepEqual([self.status, self.body.error], [400, "invalid_reference"]);
    for (const parentId of ["no-such-asset", foreign, retired]) {
      const patch = await owner.call("PATCH", `${a}/assets/${id}`, { name: "Moved tractor", parentId });
      assert.deepEqual([patch.status, patch.body.error], [404, "not_found"], parentId);
      const create = await owner.call("POST", `${a}/assets`, { kind: "machine", name: "Orphan", type: "tractor", parentId });
      assert.deepEqual([create.status, create.body.error], [404, "not_found"], parentId);
    }
    const unchanged = await asset(id);
    assert.deepEqual([unchanged.parentId, unchanged.name], [shed, "Parked tractor"]);
    assert.ok(!(await owner.ok("GET", `${a}/assets`)).some((x: { name: string }) => x.name === "Orphan"));

    await owner.ok("PATCH", `${a}/assets/${id}`, { parentId: null });
    assert.equal((await asset(id)).parentId, null);
  });

  test("the type must fit the kind, also when it is changed later; the kind itself is fixed", async () => {
    const tractor = await machine("Typed tractor");
    const barn = (await owner.ok("POST", `${a}/assets`, { kind: "building", name: "Typed barn", type: "barn" })).id;
    for (const [id, type] of [[tractor, "barn"], [tractor, "spaceship"], [barn, "tractor"]]) {
      const res = await owner.call("PATCH", `${a}/assets/${id}`, { name: "Renamed anyway", type });
      assert.deepEqual([res.status, res.body.error], [400, "validation"], type);
    }
    assert.deepEqual([(await asset(tractor)).type, (await asset(tractor)).name, (await asset(barn)).type], ["tractor", "Typed tractor", "barn"]);

    await owner.ok("PATCH", `${a}/assets/${tractor}`, { type: "combine" });
    await owner.ok("PATCH", `${a}/assets/${barn}`, { type: "other", kind: "machine" });
    assert.deepEqual([(await asset(tractor)).type, (await asset(tractor)).kind], ["combine", "machine"]);
    assert.deepEqual([(await asset(barn)).type, (await asset(barn)).kind], ["other", "building"]);
  });

  test("the list is sorted by name and an edit keeps what was not sent", async () => {
    const id = await machine("Zetor 7211", { status: "attention", notes: "Starts badly when cold", details: { make: "Zetor", year: 1988, plate: "PO 7211" } });
    await machine("Aebi mower");
    const names: string[] = (await worker.ok("GET", `${a}/assets`)).map((x: { name: string }) => x.name);
    assert.ok(names.indexOf("Aebi mower") < names.indexOf("Zetor 7211"));
    assert.ok(names.indexOf("Aebi mower") >= 0);

    await owner.ok("PATCH", `${a}/assets/${id}`, { name: " Zetor 7211 Turbo " });
    await owner.ok("PATCH", `${a}/assets/${id}`, { notes: "" });
    const now = await asset(id);
    assert.deepEqual(
      { name: now.name, status: now.status, notes: now.notes, type: now.type, make: now.details.make, year: now.details.year, plate: now.details.plate },
      { name: "Zetor 7211 Turbo", status: "attention", notes: null, type: "tractor", make: "Zetor", year: 1988, plate: "PO 7211" },
    );
    for (const res of [await worker.call("PATCH", `${a}/assets/${id}`, { name: "Mine" }), await worker.call("DELETE", `${a}/assets/${id}`)]) {
      assert.deepEqual([res.status, res.body.error], [403, "forbidden"]);
    }
    assert.equal((await asset(id)).name, "Zetor 7211 Turbo");
  });
});

describe("deleted assets", () => {
  test("a deleted machine disappears from lists, tickets and contacts and cannot be used anymore", async () => {
    const id = await machine("Sold tractor");
    const kept = await machine("Kept tractor");
    const contact = (await owner.ok("POST", `${a}/contacts`, { name: "Buyer of the tractor" })).id;
    await owner.ok("PUT", `${a}/assets/${id}/contacts/${contact}`, { role: "Buyer" });
    const ticket = (await owner.ok("POST", `${a}/tickets`, { title: "Prepare for sale", assetIds: [id, kept] })).id;
    const file = await photo("asset", id);
    const linkedAssets = async () => [(await owner.ok("GET", `${a}/tickets/${ticket}`)).assetIds, (await owner.ok("GET", `${a}/tickets`)).find((t: { id: string }) => t.id === ticket).assetIds];
    assert.deepEqual((await linkedAssets()).map((l) => [...l].sort()), [[id, kept].sort(), [id, kept].sort()]);

    assert.deepEqual(await admin.ok("DELETE", `${a}/assets/${id}`), { ok: true });
    assert.ok(!(await owner.ok("GET", `${a}/assets`)).some((x: { id: string }) => x.id === id));
    assert.ok((await owner.ok("GET", `${a}/assets`)).some((x: { id: string }) => x.id === kept));
    assert.deepEqual(await linkedAssets(), [[kept], [kept]]);
    assert.deepEqual((await owner.ok("GET", `${a}/contacts`)).find((c: { id: string }) => c.id === contact).assets, []);

    const gone: [string, string, object?][] = [
      ["GET", `${a}/assets/${id}`],
      ["PATCH", `${a}/assets/${id}`, { name: "Back again" }],
      ["DELETE", `${a}/assets/${id}`],
      ["POST", `${a}/assets/${id}/readings`, { kind: "hours", value: 1, recordedAt: "2030-01-01" }],
      ["POST", `${a}/assets/${id}/cover`, { fileId: file }],
      ["PUT", `${a}/assets/${id}/contacts/${contact}`, { role: "Buyer" }],
      ["GET", `${a}/files/${file}/thumb`],
    ];
    for (const [method, url, body] of gone) {
      const res = await owner.call(method as "GET", url, body);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], `${method} ${url}`);
    }
    assert.equal((await upload(owner, orgA, { ownerType: "asset", ownerId: id }, { name: "late.png", type: "image/png", data: await png() })).status, 404);
    for (const res of [await owner.call("POST", `${a}/tickets`, { title: "Uses a sold tractor", assetIds: [id] }), await owner.call("PATCH", `${a}/tickets/${ticket}`, { assetIds: [id, kept] }), await owner.call("POST", `${a}/notes`, { body: "About the sold tractor", assetId: id })]) {
      assert.deepEqual([res.status, res.body.error], [400, "invalid_reference"]);
    }
    assert.deepEqual(await linkedAssets(), [[kept], [kept]]);
  });
});
