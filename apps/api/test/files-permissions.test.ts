import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, png, signUp, startApp, stopApp, upload, type Client } from "./helpers.js";

/** Farm with an owner and two employees: `worker` is assigned to the ticket, `other` is not involved. */
let owner: Client, worker: Client, other: Client;
let orgId: string, o: string, ticket: string, workerId: string;
const PDF = Buffer.from("%PDF-1.4\n% test document\n");

before(async () => {
  await startApp();
  const farm = await signUp("files-owner@example.com", "Fiona Files", "Files Farm");
  owner = farm.c;
  orgId = farm.orgId;
  o = `/api/o/${orgId}`;
  const w = await addMember(owner, orgId, "files-worker@example.com", "Wim Worker", "employee");
  worker = w.c;
  workerId = w.userId;
  other = (await addMember(owner, orgId, "files-other@example.com", "Otto Other", "employee")).c;
  ticket = (await owner.ok("POST", `${o}/tickets`, { title: "Ticket with files", assigneeIds: [workerId] })).id;
});

after(stopApp);

describe("who may attach and remove files", () => {
  test("on a ticket only people who may work on it; everyone who sees it may look", async () => {
    const file = { name: "work.png", type: "image/png", data: await png() };
    const refused = await upload(other, orgId, { ownerType: "ticket", ownerId: ticket }, file);
    assert.deepEqual([refused.status, refused.body.error], [403, "forbidden"]);
    const up = await upload(worker, orgId, { ownerType: "ticket", ownerId: ticket }, file);
    assert.equal(up.status, 200);
    const url = `${o}/files/${up.body.id}`;

    assert.equal((await other.call("GET", `${url}/thumb`)).status, 200);
    assert.deepEqual([(await other.call("PATCH", url, { caption: "mine now" })).status, (await other.call("DELETE", url)).status], [403, 403]);
    assert.equal((await owner.ok("GET", `${o}/tickets/${ticket}`)).files.find((f: { id: string }) => f.id === up.body.id).caption, null);

    await owner.ok("PATCH", url, { caption: "Checked by the owner" });
    await worker.ok("DELETE", url);
    assert.equal((await other.call("GET", `${url}/thumb`)).status, 404);
  });

  test("on a machine only managers; on a note only its author", async () => {
    const asset = (await owner.ok("POST", `${o}/assets`, { kind: "machine", name: "Loader", type: "loader" })).id;
    const photo = await upload(owner, orgId, { ownerType: "asset", ownerId: asset }, { name: "loader.png", type: "image/png", data: await png() });
    const assetFile = `${o}/files/${photo.body.id}`;
    assert.equal((await worker.call("GET", `${assetFile}/preview`)).status, 200);
    assert.deepEqual([(await worker.call("PATCH", assetFile, { caption: "x" })).body.error, (await worker.call("DELETE", assetFile)).body.error], ["forbidden", "forbidden"]);
    assert.equal((await owner.ok("GET", `${o}/assets/${asset}`)).files.length, 1);

    const shared = (await worker.ok("POST", `${o}/notes`, { body: "Shared note", shared: true })).id;
    const secret = (await worker.ok("POST", `${o}/notes`, { body: "Private note" })).id;
    const onShared = await upload(worker, orgId, { ownerType: "note", ownerId: shared }, { name: "s.png", type: "image/png", data: await png() });
    const onSecret = await upload(worker, orgId, { ownerType: "note", ownerId: secret }, { name: "p.pdf", type: "application/pdf", data: PDF });
    assert.deepEqual([onShared.status, onSecret.status], [200, 200]);

    assert.equal((await upload(other, orgId, { ownerType: "note", ownerId: shared }, { name: "x.pdf", type: "application/pdf", data: PDF })).status, 403);
    assert.equal((await other.call("GET", `${o}/files/${onShared.body.id}/original`)).status, 200);
    assert.deepEqual([(await other.call("PATCH", `${o}/files/${onShared.body.id}`, { caption: "x" })).status, (await owner.call("DELETE", `${o}/files/${onShared.body.id}`)).status], [403, 403]);
    for (const c of [other, owner]) {
      assert.equal((await c.call("GET", `${o}/files/${onSecret.body.id}/original`)).status, 404, "a private note's file is invisible, even to the owner of the farm");
      assert.equal((await c.call("DELETE", `${o}/files/${onSecret.body.id}`)).status, 404);
    }

    const mine = await worker.call<Buffer>("GET", `${o}/files/${onSecret.body.id}/download`);
    assert.ok(mine.body.equals(PDF));
    await worker.ok("PATCH", `${o}/files/${onShared.body.id}`, { caption: "By the author" });
    const note = (await other.ok("GET", `${o}/notes`)).find((n: { id: string }) => n.id === shared);
    assert.deepEqual(note.files.map((f: { id: string; caption: string }) => [f.id, f.caption]), [[onShared.body.id, "By the author"]]);

    // a note that goes away takes its files with it
    await worker.ok("DELETE", `${o}/notes/${shared}`);
    assert.equal((await worker.call("GET", `${o}/files/${onShared.body.id}/original`)).status, 404);
    assert.equal((await worker.call("GET", `${o}/files/${onSecret.body.id}/original`)).status, 200);
  });
});
