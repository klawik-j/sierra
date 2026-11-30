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

async function dimensions(image: Buffer) {
  const { default: sharp } = await import("sharp");
  const meta = await sharp(image).metadata();
  return { format: meta.format, width: meta.width, height: meta.height };
}
const fileCount = async (id = ticket) => (await owner.ok("GET", `${o}/tickets/${id}`)).files.length;

describe("upload limit", () => {
  test("a file of exactly the maximum size is accepted, one byte more is refused with 413 too_large", async () => {
    const { MAX_UPLOAD_BYTES } = await import("../src/features/files/routes.js");
    assert.equal(MAX_UPLOAD_BYTES, 25 * 1024 * 1024);
    const before = await fileCount();
    const full = Buffer.alloc(MAX_UPLOAD_BYTES, 0x20);
    PDF.copy(full);

    const tooBig = await upload(owner, orgId, { ownerType: "ticket", ownerId: ticket }, { name: "too-big.pdf", type: "application/pdf", data: Buffer.concat([full, Buffer.from(" ")]) });
    assert.equal(tooBig.status, 413);
    assert.deepEqual(tooBig.body, { error: "too_large", message: "File is too large" });
    assert.equal(await fileCount(), before, "nothing is attached");

    const ok = await upload(owner, orgId, { ownerType: "ticket", ownerId: ticket }, { name: "just-fits.pdf", type: "application/pdf", data: full });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.size, MAX_UPLOAD_BYTES);
    const back = await owner.call<Buffer>("GET", `${o}/files/${ok.body.id}/original`);
    assert.equal(back.status, 200);
    assert.ok(back.body.equals(full), "the stored file is complete");
    await owner.ok("DELETE", `${o}/files/${ok.body.id}`);
    assert.equal(await fileCount(), before);
  });
});

describe("file variants", () => {
  test("a photo is served as thumbnail, preview and original; only the original carries the file name", async () => {
    const data = await png(2000, 1000);
    const up = await upload(worker, orgId, { ownerType: "ticket", ownerId: ticket }, { name: "zdjęcie pola (1).png", type: "image/png", data });
    assert.equal(up.status, 200);
    assert.deepEqual(
      { name: up.body.name, mime: up.body.mime, size: up.body.size, width: up.body.width, height: up.body.height, isImage: up.body.isImage, uploadedBy: up.body.uploadedBy, ownerType: up.body.ownerType, ownerId: up.body.ownerId },
      { name: "zdjęcie pola (1).png", mime: "image/png", size: data.length, width: 2000, height: 1000, isImage: true, uploadedBy: workerId, ownerType: "ticket", ownerId: ticket },
    );
    const url = `${o}/files/${up.body.id}`;

    for (const [variant, width, height] of [["thumb", 480, 240], ["preview", 1600, 800]] as const) {
      const res = await other.call<Buffer>("GET", `${url}/${variant}`);
      assert.equal(res.status, 200, variant);
      assert.equal(res.headers["content-type"], "image/jpeg", variant);
      assert.equal(res.headers["content-disposition"], undefined, variant);
      assert.equal(res.headers["x-content-type-options"], "nosniff", variant);
      assert.equal(res.headers["cache-control"], "private, max-age=31536000, immutable", variant);
      assert.deepEqual(await dimensions(res.body), { format: "jpeg", width, height }, variant);
    }

    const original = await other.call<Buffer>("GET", `${url}/original`);
    assert.equal(original.status, 200);
    assert.equal(original.headers["content-type"], "image/png");
    assert.equal(original.headers["content-disposition"], "inline; filename*=UTF-8''zdj%C4%99cie%20pola%20(1).png");
    assert.equal(original.headers["x-content-type-options"], "nosniff");
    assert.equal(original.headers["cache-control"], "private, max-age=31536000, immutable");
    assert.ok(original.body.equals(data), "the original comes back byte for byte");

    const download = await other.call<Buffer>("GET", `${url}/download`);
    assert.equal(download.headers["content-type"], "image/png");
    assert.equal(download.headers["content-disposition"], "attachment; filename*=UTF-8''zdj%C4%99cie%20pola%20(1).png");
    assert.ok(download.body.equals(data));
  });

  test("small photos are never enlarged", async () => {
    const up = await upload(worker, orgId, { ownerType: "ticket", ownerId: ticket }, { name: "small.png", type: "image/png", data: await png(64, 48) });
    for (const variant of ["thumb", "preview"]) {
      const res = await worker.call<Buffer>("GET", `${o}/files/${up.body.id}/${variant}`);
      assert.deepEqual(await dimensions(res.body), { format: "jpeg", width: 64, height: 48 }, variant);
    }
  });

  test("a PDF has no image variants: it is served as the document itself", async () => {
    const up = await upload(worker, orgId, { ownerType: "ticket", ownerId: ticket, tag: "document" }, { name: "Instrukcja obsługi.pdf", type: "application/pdf", data: PDF });
    assert.deepEqual({ isImage: up.body.isImage, width: up.body.width, height: up.body.height, mime: up.body.mime, size: up.body.size }, { isImage: false, width: null, height: null, mime: "application/pdf", size: PDF.length });
    for (const [variant, disposition] of [["original", "inline"], ["preview", "inline"], ["download", "attachment"]]) {
      const res = await other.call<Buffer>("GET", `${o}/files/${up.body.id}/${variant}`);
      assert.equal(res.status, 200, variant);
      assert.equal(res.headers["content-type"], "application/pdf", variant);
      assert.equal(res.headers["content-disposition"], `${disposition}; filename*=UTF-8''Instrukcja%20obs%C5%82ugi.pdf`, variant);
      assert.equal(res.headers["x-content-type-options"], "nosniff", variant);
      assert.ok(res.body.equals(PDF), variant);
    }
  });

  test("a deleted file is gone in every variant and so are the files of a deleted ticket", async () => {
    const temp = (await owner.ok("POST", `${o}/tickets`, { title: "Short-lived ticket" })).id;
    const first = await upload(owner, orgId, { ownerType: "ticket", ownerId: temp }, { name: "a.png", type: "image/png", data: await png() });
    const second = await upload(owner, orgId, { ownerType: "ticket", ownerId: temp }, { name: "b.pdf", type: "application/pdf", data: PDF });
    assert.equal((await owner.call("GET", `${o}/files/${first.body.id}/preview`)).status, 200);

    await owner.ok("DELETE", `${o}/files/${first.body.id}`);
    for (const variant of ["thumb", "preview", "original", "download"]) {
      const res = await owner.call("GET", `${o}/files/${first.body.id}/${variant}`);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], variant);
    }
    assert.deepEqual((await owner.ok("GET", `${o}/tickets/${temp}`)).files.map((f: { id: string }) => f.id), [second.body.id]);
    assert.equal((await owner.call("DELETE", `${o}/files/${first.body.id}`)).status, 404);

    assert.equal((await owner.call("GET", `${o}/files/${second.body.id}/original`)).status, 200);
    await owner.ok("DELETE", `${o}/tickets/${temp}`);
    assert.equal((await owner.call("GET", `${o}/files/${second.body.id}/original`)).status, 404);
    assert.equal((await upload(owner, orgId, { ownerType: "ticket", ownerId: temp }, { name: "c.pdf", type: "application/pdf", data: PDF })).status, 404);
  });
});

describe("upload rules", () => {
  test("an upload needs a file and an existing owner", async () => {
    const before = await fileCount();
    const file = { name: "doc.pdf", type: "application/pdf", data: PDF };
    const boundary = "----sierra-no-file";
    const noFile = await owner.call("POST", `${o}/files`, Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="ownerType"\r\n\r\nticket\r\n--${boundary}--\r\n`), {
      "content-type": `multipart/form-data; boundary=${boundary}`,
    });
    assert.deepEqual([noFile.status, noFile.body.error, noFile.body.message], [400, "validation", "file: missing"]);
    const notMultipart = await owner.call("POST", `${o}/files`, { ownerType: "ticket", ownerId: ticket });
    assert.deepEqual([notMultipart.status, notMultipart.body.error], [406, "bad_request"]);

    for (const fields of [{ ownerId: ticket }, { ownerType: "ticket" }, { ownerType: "user", ownerId: ticket }, { ownerType: "ticket", ownerId: "   " }] as Record<string, string>[]) {
      const res = await upload(owner, orgId, fields, file);
      assert.deepEqual([res.status, res.body.error], [400, "validation"], JSON.stringify(fields));
    }
    for (const ownerType of ["ticket", "asset", "note"]) {
      const res = await upload(owner, orgId, { ownerType, ownerId: "no-such-id" }, file);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], ownerType);
    }
    assert.equal(await fileCount(), before);
    assert.equal((await upload(owner, orgId, { ownerType: " ticket ", ownerId: ` ${ticket} ` }, file)).status, 200, "surrounding spaces in fields are ignored");
    assert.equal(await fileCount(), before + 1);
  });

  test("tag and caption are set on upload and changed separately afterwards", async () => {
    const data = await png();
    const plain = await upload(worker, orgId, { ownerType: "ticket", ownerId: ticket, tag: "sideways", caption: "   " }, { name: "p.png", type: "image/png", data });
    assert.deepEqual({ tag: plain.body.tag, caption: plain.body.caption }, { tag: "other", caption: null }, "an unknown tag falls back to other");
    const up = await upload(worker, orgId, { ownerType: "ticket", ownerId: ticket, tag: "before", caption: "  Cracked hose " }, { name: "q.png", type: "image/png", data });
    assert.deepEqual({ tag: up.body.tag, caption: up.body.caption }, { tag: "before", caption: "Cracked hose" });
    const url = `${o}/files/${up.body.id}`;
    const read = async () => {
      const f = (await owner.ok("GET", `${o}/tickets/${ticket}`)).files.find((x: { id: string }) => x.id === up.body.id);
      return { tag: f.tag, caption: f.caption };
    };

    await worker.ok("PATCH", url, { caption: "Hose replaced" });
    assert.deepEqual(await read(), { tag: "before", caption: "Hose replaced" });
    await worker.ok("PATCH", url, { tag: "after" });
    assert.deepEqual(await read(), { tag: "after", caption: "Hose replaced" });
    await worker.ok("PATCH", url, {});
    assert.deepEqual(await read(), { tag: "after", caption: "Hose replaced" });
    await worker.ok("PATCH", url, { caption: "" });
    assert.deepEqual(await read(), { tag: "after", caption: null });

    const bad = await worker.call("PATCH", url, { tag: "sideways" });
    assert.deepEqual([bad.status, bad.body.error, bad.body.issues[0].path], [400, "validation", "tag"]);
    const long = await worker.call("PATCH", url, { caption: "x".repeat(301) });
    assert.deepEqual([long.status, long.body.error, long.body.issues[0].path], [400, "validation", "caption"]);
    assert.deepEqual(await read(), { tag: "after", caption: null });
    assert.equal((await worker.call("PATCH", `${o}/files/no-such-file`, { tag: "after" })).status, 404);
  });

  test("a HEIC photo sent without an image type is still handled as a photo", async () => {
    const { default: sharp } = await import("sharp");
    const heif = await sharp({ create: { width: 320, height: 240, channels: 3, background: "#3a7d44" } }).heif({ compression: "av1" }).toBuffer();
    const up = await upload(worker, orgId, { ownerType: "ticket", ownerId: ticket }, { name: "IMG_0042.HEIC", type: "application/octet-stream", data: heif });
    assert.equal(up.status, 200);
    assert.deepEqual({ mime: up.body.mime, isImage: up.body.isImage, width: up.body.width, height: up.body.height }, { mime: "image/heic", isImage: true, width: 320, height: 240 });
    const preview = await worker.call<Buffer>("GET", `${o}/files/${up.body.id}/preview`);
    assert.equal(preview.headers["content-type"], "image/jpeg");
    assert.deepEqual(await dimensions(preview.body), { format: "jpeg", width: 320, height: 240 });
    assert.equal((await worker.call("GET", `${o}/files/${up.body.id}/original`)).headers["content-type"], "image/heic");

    const before = await fileCount();
    for (const [name, type, data] of [
      ["IMG_0043.heic", "application/octet-stream", Buffer.from("not a photo at all")],
      ["archive.zip", "application/octet-stream", Buffer.from("PK\u0003\u0004")],
      ["notes.txt", "text/plain", Buffer.from("hello")],
    ] as const) {
      const res = await upload(worker, orgId, { ownerType: "ticket", ownerId: ticket }, { name, type, data });
      assert.deepEqual([res.status, res.body.error], [415, "unsupported_type"], name);
    }
    assert.equal(await fileCount(), before);
  });

  test("photos and documents on a ticket appear in its history and only photos count as photos", async () => {
    const id = (await owner.ok("POST", `${o}/tickets`, { title: "History of attachments", assigneeIds: [workerId] })).id;
    await upload(worker, orgId, { ownerType: "ticket", ownerId: id, tag: "after" }, { name: "after.png", type: "image/png", data: await png() });
    await upload(owner, orgId, { ownerType: "ticket", ownerId: id, tag: "document" }, { name: "invoice.pdf", type: "application/pdf", data: PDF });
    const detail = await owner.ok("GET", `${o}/tickets/${id}`);
    assert.equal(detail.photoCount, 1);
    assert.deepEqual(detail.files.map((f: { name: string }) => f.name).sort(), ["after.png", "invoice.pdf"]);
    const logged = detail.activity.filter((a: { action: string }) => a.action !== "created").map((a: { action: string; actorId: string; data: object }) => [a.action, a.actorId, a.data]);
    assert.deepEqual(logged.sort(), [["file", (await owner.ok("GET", "/api/me")).user.id, { tag: "document" }], ["photo", workerId, { tag: "after" }]]);
    assert.equal((await owner.ok("GET", `${o}/tickets`)).find((t: { id: string }) => t.id === id).photoCount, 1);
  });
});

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
