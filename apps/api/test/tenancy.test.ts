import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { png, startApp, stopApp, twoFarms, upload, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let ownerA: Client, ownerB: Client;
let orgA: string, orgB: string;
let ids: { owner: string; admin: string; worker: string };

before(async () => {
  await startApp();
  ({ ownerA, ownerB, orgA, orgB, ids } = await twoFarms());
});

after(stopApp);

describe("tenant isolation", () => {
  let ticketA: string, assetA: string, contactA: string, fileA: string, noteA: string;

  before(async () => {
    assetA = (await ownerA.ok("POST", `/api/o/${orgA}/assets`, { kind: "machine", name: "Tractor A", type: "tractor" })).id;
    contactA = (await ownerA.ok("POST", `/api/o/${orgA}/contacts`, { name: "Mechanic A", phone: "+48 600 000 000" })).id;
    ticketA = (await ownerA.ok("POST", `/api/o/${orgA}/tickets`, { title: "Secret of farm A", assetIds: [assetA] })).id;
    noteA = (await ownerA.ok("POST", `/api/o/${orgA}/notes`, { body: "shared in A", shared: true })).id;
    const up = await upload(ownerA, orgA, { ownerType: "ticket", ownerId: ticketA, tag: "before" }, { name: "a.png", type: "image/png", data: await png() });
    assert.equal(up.status, 200);
    fileA = up.body.id;
  });

  test("another farm's URL is a 404 for non-members", async () => {
    for (const p of ["bootstrap", "tickets", "assets", "contacts", "notes", "activity", "notifications", "invitations", `tickets/${ticketA}`, `files/${fileA}/thumb`]) {
      assert.equal((await ownerB.call("GET", `/api/o/${orgA}/${p}`)).status, 404, p);
    }
    assert.equal((await ownerB.call("POST", `/api/o/${orgA}/tickets`, { title: "intruder" })).status, 404);
    assert.equal((await ownerB.call("PATCH", `/api/o/${orgA}`, { name: "Hacked" })).status, 404);
  });

  test("ids from another farm cannot be reached through one's own farm", async () => {
    const b = `/api/o/${orgB}`;
    assert.equal((await ownerB.call("GET", `${b}/tickets/${ticketA}`)).status, 404);
    assert.equal((await ownerB.call("PATCH", `${b}/tickets/${ticketA}`, { title: "x" })).status, 404);
    assert.equal((await ownerB.call("DELETE", `${b}/tickets/${ticketA}`)).status, 404);
    assert.equal((await ownerB.call("POST", `${b}/tickets/${ticketA}/comments`, { body: "x" })).status, 404);
    assert.equal((await ownerB.call("GET", `${b}/assets/${assetA}`)).status, 404);
    assert.equal((await ownerB.call("PATCH", `${b}/assets/${assetA}`, { name: "x" })).status, 404);
    assert.equal((await ownerB.call("PATCH", `${b}/contacts/${contactA}`, { name: "x" })).status, 404);
    assert.equal((await ownerB.call("PATCH", `${b}/notes/${noteA}`, { body: "x" })).status, 404);
    assert.equal((await ownerB.call("GET", `${b}/files/${fileA}/original`)).status, 404);
    assert.equal((await ownerB.call("DELETE", `${b}/files/${fileA}`)).status, 404);
    assert.equal((await upload(ownerB, orgB, { ownerType: "ticket", ownerId: ticketA }, { name: "a.png", type: "image/png", data: await png() })).status, 404);
  });

  test("foreign ids cannot be linked to own records", async () => {
    const b = `/api/o/${orgB}`;
    assert.equal((await ownerB.call("POST", `${b}/tickets`, { title: "t", assetIds: [assetA] })).body.error, "invalid_reference");
    assert.equal((await ownerB.call("POST", `${b}/tickets`, { title: "t", contactIds: [contactA] })).body.error, "invalid_reference");
    assert.equal((await ownerB.call("POST", `${b}/tickets`, { title: "t", assigneeIds: [ids.worker] })).body.error, "invalid_reference");
    assert.equal((await ownerB.call("POST", `${b}/notes`, { body: "n", ticketId: ticketA })).status, 404);
    assert.equal((await ownerB.call("POST", `${b}/notes`, { body: "n", assetId: assetA })).body.error, "invalid_reference");
  });

  test("lists only contain own data and numbering is per farm", async () => {
    const created = await ownerB.ok("POST", `/api/o/${orgB}/tickets`, { title: "First of B" });
    assert.equal(created.key, "BET-1");
    const list = await ownerB.ok("GET", `/api/o/${orgB}/tickets`);
    assert.deepEqual(list.map((t: { title: string }) => t.title), ["First of B"]);
    assert.equal((await ownerB.ok("GET", `/api/o/${orgB}/assets`)).length, 0);
    assert.equal((await ownerB.ok("GET", `/api/o/${orgB}/notes`)).length, 0);
    assert.ok((await ownerB.ok("GET", `/api/o/${orgB}/activity`)).every((a: { entityLabel: string }) => !a.entityLabel.includes("Secret")));
  });
});
