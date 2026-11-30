import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { png, startApp, stopApp, twoFarms, upload, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let ownerA: Client, workerA: Client;
let orgA: string;

before(async () => {
  await startApp();
  ({ ownerA, workerA, orgA } = await twoFarms());
});

after(stopApp);

describe("assets", () => {
  test("readings, cover photo and contact links", async () => {
    const a = `/api/o/${orgA}`;
    const id = (await ownerA.ok("POST", `${a}/assets`, { kind: "machine", name: "Deere", type: "tractor", details: { plate: "PO 123", inspectionDue: "2030-01-01" } })).id;
    await workerA.ok("POST", `${a}/assets/${id}/readings`, { kind: "hours", value: 100, recordedAt: "2030-01-01" });
    await workerA.ok("POST", `${a}/assets/${id}/readings`, { kind: "hours", value: 140, recordedAt: "2030-02-01" });
    await workerA.ok("POST", `${a}/assets/${id}/readings`, { kind: "km", value: 5000, recordedAt: "2030-01-15" });
    const up = await upload(ownerA, orgA, { ownerType: "asset", ownerId: id }, { name: "t.png", type: "image/png", data: await png() });
    assert.equal(up.status, 200);
    assert.equal((await upload(workerA, orgA, { ownerType: "asset", ownerId: id }, { name: "t.png", type: "image/png", data: await png() })).status, 403);
    const contact = (await ownerA.ok("POST", `${a}/contacts`, { name: "Dealer" })).id;
    await ownerA.ok("PUT", `${a}/assets/${id}/contacts/${contact}`, { role: "Dealer" });

    const detail = await workerA.ok("GET", `${a}/assets/${id}`);
    assert.equal(detail.hours, 140);
    assert.equal(detail.km, 5000);
    assert.equal(detail.coverFileId, up.body.id);
    assert.equal(detail.details.plate, "PO 123");
    assert.equal(detail.readings.length, 3);
    assert.deepEqual(detail.contacts, [{ contactId: contact, role: "Dealer" }]);
    const listed = (await ownerA.ok("GET", `${a}/contacts`)).find((c: { id: string }) => c.id === contact);
    assert.deepEqual(listed.assets, [{ assetId: id, role: "Dealer" }]);

    await ownerA.ok("PATCH", `${a}/assets/${id}`, { status: "attention" });
    const after = await ownerA.ok("GET", `${a}/assets/${id}`);
    assert.equal(after.status, "attention");
    assert.equal(after.details.plate, "PO 123");

    await ownerA.ok("DELETE", `${a}/files/${up.body.id}`);
    assert.equal((await ownerA.ok("GET", `${a}/assets/${id}`)).coverFileId, null);
    await ownerA.ok("DELETE", `${a}/assets/${id}`);
    assert.equal((await ownerA.call("GET", `${a}/assets/${id}`)).status, 404);
  });
});
