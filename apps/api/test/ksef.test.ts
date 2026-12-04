import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { KsefInvoiceDto, KsefInvoiceSummaryDto, KsefStatusDto } from "@sierra/shared";
import { startKsefFake } from "./ksef-fake.js";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let fake: Awaited<ReturnType<typeof startKsefFake>>;
let owner: Client, admin: Client, worker: Client, ownerB: Client;
let orgA: string, orgB: string;
let a: string, b: string;
let syncIdle: () => Promise<void>;

const NIP_A = "6278583439";
const NIP_B = "9514140026";

before(async () => {
  fake = await startKsefFake();
  await startApp({ ...fake.env, KSEF_SYNC_MIN_MINUTES: "0", KSEF_POLL_MS: "5", KSEF_RATE_LIMIT: "1000", SECRETS_KEY: Buffer.alloc(32, 7).toString("base64") });
  ({ syncIdle } = await import("../src/features/ksef/index.js"));
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB } = farms);
  ({ orgA, orgB } = farms);
  a = `/api/o/${orgA}`;
  b = `/api/o/${orgB}`;
});

after(async () => {
  fake.close();
  await stopApp();
});

const status = (c: Client = owner, base = a) => c.ok<KsefStatusDto>("GET", `${base}/ksef`);
const list = (c: Client = owner, base = a, query = "") => c.ok<KsefInvoiceSummaryDto[]>("GET", `${base}/ksef/invoices${query}`);
const connect = (token: string, extra: Record<string, unknown> = {}, c: Client = owner, base = a) => c.call("PUT", `${base}/ksef`, { nip: NIP_A, token, from: day(-7), ...extra });

describe("connecting a farm", () => {
  test("nothing is connected at first; employees see none of it", async () => {
    const s = await status();
    assert.equal(s.connected, false);
    assert.equal(s.secretsReady, true);
    assert.equal(s.testAllowed, false);
    assert.equal(s.inbox, 0);
    assert.equal((await status(admin)).connected, false, "an admin sees the status");
    assert.equal((await worker.call("GET", `${a}/ksef`)).status, 403);
  });

  test("only the owner connects", async () => {
    assert.equal((await connect(fake.token(NIP_A), {}, admin)).status, 403);
    assert.equal((await connect(fake.token(NIP_A), {}, worker)).status, 403);
  });

  test("the NIP, the token and the first day are checked before KSeF is asked", async () => {
    const before = fake.state.requests.length;
    const bad = await connect(fake.token(NIP_A), { nip: "1234567890" });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "validation");
    assert.equal((await connect("not a token")).body.error, "validation");
    assert.equal((await connect(fake.token(NIP_B))).body.error, "ksef_token_wrong_nip");
    assert.equal((await connect(fake.token(NIP_A), { from: day(1) })).body.error, "ksef_from_future");
    assert.equal((await connect(fake.token(NIP_A), { environment: "test" })).status, 403, "the test environment only for farms the server allows");
    assert.equal(fake.state.requests.length, before, "KSeF was not called");
  });

  test("a token KSeF refuses is not kept, with the reason", async () => {
    const expired = fake.token(NIP_A);
    fake.expire(expired);
    const res = await connect(expired);
    assert.equal(res.status, 400);
    assert.equal(res.body.error, "ksef_token_expired");
    assert.match(res.body.message, /poza okresem/);
    const revoked = fake.token(NIP_A);
    fake.revoke(revoked);
    assert.equal((await connect(revoked)).body.error, "ksef_token_revoked");
    assert.equal((await connect(fake.token(NIP_A, "wrong"))).body.error, "ksef_token_invalid");
    assert.equal((await status()).connected, false);
  });

  test("a NIP with spaces and dashes is read; the token is kept encrypted and never shown", async () => {
    fake.seed(NIP_A);
    const token = fake.token(NIP_A);
    const res = await connect(` ${token.slice(0, 30)}\n${token.slice(30)} `, { nip: "627-858-34-39" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const s = res.body as KsefStatusDto;
    assert.equal(s.connected, true);
    assert.equal(s.nip, NIP_A);
    assert.equal(s.environment, "prod");
    assert.equal(s.state, "ok");
    assert.ok(s.tokenValidTo && new Date(s.tokenValidTo).getTime() > Date.now() + 80 * 864e5, "KSeF said when the token expires");
    const secret = token.split("|").pop()!;
    assert.ok(!JSON.stringify(s).includes(secret));
    const { db } = await import("../src/db/client.js");
    const { ksefConnections } = await import("../src/db/schema.js");
    const rows = await db.select().from(ksefConnections);
    const row = rows.find((r) => r.orgId === orgA)!;
    assert.ok(!JSON.stringify(row).includes(secret), "no plaintext token in the database");
    assert.equal(row.tokenRef, token.split("|")[0]);
    assert.equal(row.tokenKeyId.length, 16);
    const { unseal } = await import("../src/core/secrets.js");
    assert.equal(unseal({ cipher: row.tokenCipher, nonce: row.tokenNonce, keyId: row.tokenKeyId }, `ksef:${orgA}`), token, "the round trip gives the token back");
    assert.throws(() => unseal({ cipher: row.tokenCipher, nonce: row.tokenNonce, keyId: row.tokenKeyId }, `ksef:${orgB}`), /cannot be opened/, "bound to its farm");
  });
});

describe("downloading invoices", () => {
  test("connecting starts the first sync: the farm's purchase invoices since the first day, once each", async () => {
    await syncIdle();
    const s = await status();
    assert.equal(s.lastSyncCount, 3);
    assert.equal(s.inbox, 3);
    assert.ok(s.syncedTo && s.lastSyncAt);
    assert.equal(s.syncing, false);
    const invoices = await list();
    assert.deepEqual(invoices.map((i) => i.number).sort(), ["FV/2026/12/0001", "KOR/2026/12/0001", "PAR/2026/12/0042"]);
    const agro = invoices.find((i) => i.number === "FV/2026/12/0001")!;
    assert.equal(agro.sellerName, "Agro-Hurt Testowy Sp. z o.o.");
    assert.equal(agro.sellerNip, "5735287530");
    assert.equal(agro.grossAmount, 789018);
    assert.equal(agro.netAmount, 707100);
    assert.equal(agro.lineCount, 4);
    assert.equal(agro.kind, "VAT");
    assert.equal(agro.status, "new");
    assert.equal(agro.readable, true);
    const kor = invoices.find((i) => i.kind === "KOR")!;
    assert.equal(kor.corrects, agro.ksefNumber);
    assert.equal(kor.grossAmount, -20412);
    const exp = fake.state.exports.at(-1)!;
    assert.equal(new Date(exp.from).getTime(), new Date(`${day(-7)}T00:00:00`).getTime(), "from the first day asked for");
    assert.equal(exp.to, null, "a week back fits one window");
  });

  test("the next sync starts at KSeF's High Water Mark and keeps each invoice once", async () => {
    const before = (await status()).syncedTo!;
    fake.addInvoice(NIP_A, fake.render({ file: "fa3-vat-fuel.xml", seller: "4124260808", number: "PAR/2026/12/0050" }, NIP_A), "4124260808");
    const res = await owner.ok<KsefStatusDto>("POST", `${a}/ksef/sync`);
    assert.equal(res.syncing, true);
    await syncIdle();
    assert.equal(fake.state.exports.at(-1)!.from, before, "the window starts where the last one ended");
    assert.equal((await status()).lastSyncCount, 1);
    assert.equal((await list()).length, 4);
  });

  test("downloading the same range again adds nothing (deduplication by KSeF number)", async () => {
    assert.equal((await connect(fake.token(NIP_A), { from: day(-8) })).status, 200, "an earlier first day starts over");
    await syncIdle();
    assert.equal(fake.state.exports.at(-1)!.from.slice(0, 10) <= day(-8), true);
    assert.equal((await status()).lastSyncCount, 0);
    assert.equal((await list()).length, 4);
  });

  test("a reconnect with the same NIP goes on from where it was", async () => {
    const before = (await status()).syncedTo;
    await connect(fake.token(NIP_A));
    assert.equal((await status()).syncedTo, before);
    await syncIdle();
  });

  test("the list filters by status; an admin manages the inbox, an employee gets 403 everywhere", async () => {
    assert.equal((await list(owner, a, "?status=new")).length, 4);
    assert.equal((await list(owner, a, "?status=approved")).length, 0);
    assert.equal((await list(owner, a, "?status=nonsense")).length, 4);
    const [first] = await list(admin);
    const detail = await admin.ok<KsefInvoiceDto>("GET", `${a}/ksef/invoices/${first!.id}`);
    assert.ok(detail.lines.length);
    for (const [method, path] of [
      ["GET", "/ksef/invoices"],
      ["GET", `/ksef/invoices/${first!.id}`],
      ["GET", `/ksef/invoices/${first!.id}/xml`],
      ["POST", `/ksef/invoices/${first!.id}/approve`],
      ["POST", `/ksef/invoices/${first!.id}/ignore`],
      ["POST", `/ksef/invoices/${first!.id}/reopen`],
      ["POST", "/ksef/sync"],
      ["DELETE", "/ksef"],
    ] as const) {
      assert.equal((await worker.call(method, `${a}${path}`, method === "POST" ? { lines: [] } : undefined)).status, 403, `${method} ${path}`);
    }
  });

  test("the invoice's XML is kept as KSeF sent it", async () => {
    const [first] = await list();
    const { fileName, xml } = await owner.ok<{ fileName: string; xml: string }>("GET", `${a}/ksef/invoices/${first!.id}/xml`);
    assert.equal(fileName, `${first!.ksefNumber}.xml`);
    assert.equal(xml, fake.invoices.find((i) => i.ksefNumber === first!.ksefNumber)!.xml);
  });

  test("another farm sees none of it: 404, and its own empty inbox", async () => {
    const [first] = await list();
    assert.equal((await ownerB.call("GET", `${b}/ksef/invoices/${first!.id}`)).status, 404);
    assert.equal((await ownerB.call("GET", `${b}/ksef/invoices/${first!.id}/xml`)).status, 404);
    assert.equal((await ownerB.call("POST", `${b}/ksef/invoices/${first!.id}/approve`, { lines: [] })).status, 404);
    assert.equal((await ownerB.call("POST", `${b}/ksef/invoices/${first!.id}/ignore`)).status, 404);
    assert.equal((await ownerB.call("POST", `${b}/ksef/invoices/${first!.id}/reopen`)).status, 404);
    assert.deepEqual(await list(ownerB, b), []);
    assert.equal((await status(ownerB, b)).connected, false);
    assert.equal((await ownerB.call("POST", `${b}/ksef/sync`)).body.error, "ksef_not_connected");
  });
});

describe("when KSeF refuses or fails", () => {
  test("a token that expired since: the sync stops and asks to reconnect", async () => {
    const token = fake.token(NIP_A);
    await connect(token);
    await syncIdle();
    fake.expire(token);
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    const s = await status();
    assert.equal(s.state, "reconnect");
    assert.equal(s.error, "ksef_token_expired");
    assert.match(s.errorDetail!, /poza okresem/);
    assert.equal((await owner.call("POST", `${a}/ksef/sync`)).body.error, "ksef_reconnect");
    await connect(fake.token(NIP_A));
    await syncIdle();
    assert.equal((await status()).state, "ok", "a new token fixes it");
  });

  test("KSeF down: the sync fails softly and is tried again later", async () => {
    fake.state.down = true;
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    const res = await connect(fake.token(NIP_A));
    fake.state.down = false;
    const s = await status();
    assert.equal(s.state, "error");
    assert.equal(s.error, "ksef_unavailable");
    assert.equal(res.status, 502, "connecting while KSeF is down says so");
    assert.equal(res.body.error, "ksef_unavailable");
  });

  test("too many requests: a short wait is waited out, a long one fails the sync", async () => {
    fake.state.tooMany = 1;
    fake.state.retryAfter = 0;
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    assert.equal((await status()).state, "ok");
    fake.state.tooMany = 1;
    fake.state.retryAfter = 3600;
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    assert.equal((await status()).error, "ksef_rate_limited");
    fake.state.tooMany = 1;
    assert.equal((await connect(fake.token(NIP_A))).status, 429);
    fake.state.tooMany = 0;
  });

  test("a failed export is reported with KSeF's words", async () => {
    fake.state.exportStatus = 500;
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    fake.state.exportStatus = 200;
    const s = await status();
    assert.equal(s.error, "ksef_failed");
    assert.match(s.errorDetail!, /stand-in/);
  });

  test("a package part that cannot be downloaded fails the sync without losing the High Water Mark", async () => {
    const before = (await status()).syncedTo;
    fake.addInvoice(NIP_A, fake.render({ file: "fa3-vat-fuel.xml", seller: "4124260808", number: "PAR/2026/12/0060" }, NIP_A), "4124260808");
    fake.state.partStatus = 500;
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    fake.state.partStatus = 200;
    assert.equal((await status()).error, "ksef_unavailable");
    assert.equal((await status()).syncedTo, before);
    await owner.ok("POST", `${a}/ksef/sync`);
    await syncIdle();
    assert.equal((await status()).lastSyncCount, 1, "the next sync gets it");
  });

  test("KSeF asks for 15 minutes between downloads", async () => {
    process.env.KSEF_SYNC_MIN_MINUTES = "15";
    const s = await status();
    assert.ok(s.nextSyncAt && new Date(s.nextSyncAt).getTime() > Date.now());
    const res = await owner.call("POST", `${a}/ksef/sync`);
    assert.equal(res.status, 429);
    assert.equal(res.body.error, "ksef_sync_too_soon");
    process.env.KSEF_SYNC_MIN_MINUTES = "0";
  });
});

describe("the test environment and disconnecting", () => {
  test("a farm the server allows may connect to KSeF's test environment", async () => {
    process.env.KSEF_TEST_ORGS = `other, ${orgB}`;
    assert.equal((await status(ownerB, b)).testAllowed, true);
    fake.seed(NIP_B);
    const before = fake.state.requests.length;
    const res = await connect(fake.token(NIP_B), { nip: NIP_B, environment: "test" }, ownerB, b);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((res.body as KsefStatusDto).environment, "test");
    await syncIdle();
    assert.equal((await list(ownerB, b)).length, 3);
    assert.ok((await list(ownerB, b)).every((i) => i.environment === "test"));
    assert.ok(fake.state.requests.length > before);
    delete process.env.KSEF_TEST_ORGS;
  });

  test("disconnecting forgets the token; the invoices stay unless removed too", async () => {
    assert.equal((await admin.call("DELETE", `${a}/ksef`)).status, 403);
    await owner.ok("DELETE", `${a}/ksef`);
    assert.equal((await status()).connected, false);
    assert.equal((await list()).length, 5);
    await owner.ok("DELETE", `${a}/ksef?invoices=all`);
    assert.deepEqual(await list(), []);
    assert.equal((await status()).inbox, 0);
  });

  test("without a key in production nothing can be stored", async () => {
    const { SECRETS_KEY, NODE_ENV } = process.env;
    delete process.env.SECRETS_KEY;
    process.env.NODE_ENV = "production";
    try {
      assert.equal((await status()).secretsReady, false);
      const res = await connect(fake.token(NIP_A));
      assert.equal(res.status, 503);
      assert.equal(res.body.error, "ksef_secrets_unavailable");
      process.env.SECRETS_KEY = "too short";
      assert.equal((await status()).secretsReady, false);
    } finally {
      process.env.SECRETS_KEY = SECRETS_KEY;
      if (NODE_ENV === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = NODE_ENV;
    }
  });
});
