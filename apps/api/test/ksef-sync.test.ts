import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { KsefInvoiceSummaryDto, KsefStatusDto } from "@sierra/shared";
import { startKsefFake } from "./ksef-fake.js";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

/** How the sync behaves at the edges: long backfills, cut and split packages, broken packages, key rotation, the daily run. */

let fake: Awaited<ReturnType<typeof startKsefFake>>;
let owner: Client;
let orgA: string;
let a: string;
let sync: typeof import("../src/features/ksef/index.js");
const NIP = "7121581761";
const K1 = Buffer.alloc(32, 1).toString("base64");

before(async () => {
  fake = await startKsefFake();
  await startApp({ ...fake.env, KSEF_SYNC_MIN_MINUTES: "0", KSEF_POLL_MS: "5", KSEF_RATE_LIMIT: "1000", SECRETS_KEY: K1 });
  sync = await import("../src/features/ksef/index.js");
  const farms = await twoFarms();
  owner = farms.ownerA;
  orgA = farms.orgA;
  a = `/api/o/${orgA}`;
});

after(async () => {
  fake.close();
  await stopApp();
});

const status = () => owner.ok<KsefStatusDto>("GET", `${a}/ksef`);
const list = () => owner.ok<KsefInvoiceSummaryDto[]>("GET", `${a}/ksef/invoices`);
const fuel = (number: string) => fake.render({ file: "fa3-vat-fuel.xml", seller: "4124260808", number }, NIP);
const syncNow = async () => {
  await owner.ok("POST", `${a}/ksef/sync`);
  await sync.syncIdle();
  return status();
};
const connection = async () => {
  const { db } = await import("../src/db/client.js");
  const { ksefConnections } = await import("../src/db/schema.js");
  return (await db.select().from(ksefConnections)).find((r) => r.orgId === orgA)!;
};

describe("a long backfill", () => {
  test("is read a month at a time, then up to the High Water Mark; the expiry comes from the token when KSeF does not say", async () => {
    fake.addInvoice(NIP, fuel("OLD/1"), "4124260808", new Date(Date.now() - 40 * 864e5));
    fake.addInvoice(NIP, fuel("NEW/1"), "4124260808");
    fake.state.tokenStatusReadable = false;
    const res = await owner.call("PUT", `${a}/ksef`, { nip: NIP, token: fake.token(NIP), from: day(-45) });
    fake.state.tokenStatusReadable = true;
    assert.equal(res.status, 200);
    const validTo = new Date((res.body as KsefStatusDto).tokenValidTo!);
    assert.ok(Math.abs(validTo.getTime() - Date.now() - 365 * 864e5) < 2 * 864e5, "the last day written in the token");
    await sync.syncIdle();
    const exports = fake.state.exports.slice(-2);
    assert.equal(exports.length, 2);
    assert.ok(exports[0]!.to, "the first window ends a month later");
    assert.equal(exports[1]!.from, exports[0]!.to, "the next starts where it ended");
    assert.equal(exports[1]!.to, null);
    assert.deepEqual((await list()).map((i) => i.number).sort(), ["NEW/1", "OLD/1"]);
  });

  test("a cut package goes on from its last invoice; a package in several parts is joined", async () => {
    for (const n of [1, 2, 3, 4, 5]) fake.addInvoice(NIP, fuel(`CUT/${n}`), "4124260808", new Date(Date.now() + n));
    await new Promise((r) => setTimeout(r, 20));
    fake.state.perPackage = 2;
    fake.state.partSize = 700;
    const before = fake.state.exports.length;
    const s = await syncNow();
    fake.state.perPackage = 1000;
    fake.state.partSize = 1 << 20;
    assert.equal(s.state, "ok");
    assert.equal(s.lastSyncCount, 5);
    assert.equal(fake.state.exports.length - before, 4, "2 + 1 + 1 + 1 new per package after the first");
    assert.equal((await list()).length, 7);
  });

  test("nothing complete yet (the window starts after the High Water Mark): nothing to do", async () => {
    fake.state.hwmLagMs = 864e5;
    const s = await syncNow();
    fake.state.hwmLagMs = 0;
    assert.equal(s.state, "ok");
    assert.equal(s.lastSyncCount, 0);
  });

  test("an empty export downloads nothing", async () => {
    const s = await syncNow();
    assert.equal(s.lastSyncCount, 0);
    assert.ok(!fake.state.requests.slice(-4).some((r) => r.startsWith("GET /storage")));
  });
});

describe("broken packages and refusals", () => {
  const failsWith = async (code: string, setUp: () => void, tearDown: () => void, state = "error") => {
    if ((await status()).state === "reconnect") {
      await owner.ok("PUT", `${a}/ksef`, { nip: NIP, token: fake.token(NIP), from: day(-45) });
      await sync.syncIdle();
    }
    fake.addInvoice(NIP, fuel(`X/${code}`), "4124260808");
    setUp();
    const s = await syncNow();
    tearDown();
    assert.equal(s.error, code);
    assert.equal(s.state, state);
  };

  test("not a ZIP", () =>
    failsWith(
      "ksef_failed",
      () => (fake.state.garbage = true),
      () => (fake.state.garbage = false),
    ));
  test("encrypted with another key", () =>
    failsWith(
      "ksef_failed",
      () => (fake.state.wrongKey = true),
      () => (fake.state.wrongKey = false),
    ));
  test("larger than the server takes", () =>
    failsWith(
      "ksef_package_too_large",
      () => (process.env.KSEF_MAX_PACKAGE_MB = "0"),
      () => delete process.env.KSEF_MAX_PACKAGE_MB,
    ));
  test("a part that cannot be reached", () =>
    failsWith(
      "ksef_unavailable",
      () => (fake.state.partBase = "http://127.0.0.1:1"),
      () => (fake.state.partBase = ""),
    ));
  test("an export that takes too long", () =>
    failsWith(
      "ksef_unavailable",
      () => (process.env.KSEF_EXPORT_TIMEOUT_MS = "0"),
      () => delete process.env.KSEF_EXPORT_TIMEOUT_MS,
    ));
  test("signing in that takes too long", () =>
    failsWith(
      "ksef_unavailable",
      () => (process.env.KSEF_AUTH_TIMEOUT_MS = "0"),
      () => delete process.env.KSEF_AUTH_TIMEOUT_MS,
    ));
  test("signing in that fails on KSeF's side", () =>
    failsWith(
      "ksef_failed",
      () => (fake.state.authResult = { code: 550, description: "Operacja została anulowana przez system" }),
      () => (fake.state.authResult = null),
    ));
  test("a token without permission in the NIP: reconnect", () =>
    failsWith(
      "ksef_no_permission",
      () => (fake.state.authResult = { code: 415, description: "Brak przypisanych uprawnień" }),
      () => (fake.state.authResult = null),
      "reconnect",
    ));
  test("exports refused: reconnect", () =>
    failsWith(
      "ksef_no_permission",
      () => (fake.state.forbidExport = true),
      () => (fake.state.forbidExport = false),
      "reconnect",
    ));
  test("KSeF unreachable", () =>
    failsWith(
      "ksef_unavailable",
      () => (process.env.KSEF_URL = "http://127.0.0.1:1/v2"),
      () => (process.env.KSEF_URL = fake.url),
    ));

  test("after all that, a sync with a new token gets every invoice it missed, once", async () => {
    await owner.ok("PUT", `${a}/ksef`, { nip: NIP, token: fake.token(NIP), from: day(-45) });
    await sync.syncIdle();
    const s = await status();
    assert.equal(s.state, "ok");
    const invoices = await list();
    assert.equal(invoices.length, new Set(invoices.map((i) => i.ksefNumber)).size);
    assert.equal(invoices.filter((i) => i.number.startsWith("X/")).length, 10, "one from each failed sync");
  });
});

describe("the key that encrypts tokens", () => {
  test("after a rotation the token is sealed again with the new key", async () => {
    const before = await connection();
    process.env.SECRETS_KEY = Buffer.alloc(32, 2).toString("hex");
    process.env.SECRETS_KEY_PREVIOUS = K1;
    assert.equal((await syncNow()).state, "ok");
    const after = await connection();
    assert.notEqual(after.tokenKeyId, before.tokenKeyId);
    assert.notEqual(after.tokenCipher, before.tokenCipher);
  });

  test("a token sealed with a key that is gone asks for a reconnect", async () => {
    process.env.SECRETS_KEY = Buffer.alloc(32, 3).toString("base64");
    delete process.env.SECRETS_KEY_PREVIOUS;
    const s = await syncNow();
    assert.equal(s.state, "reconnect");
    assert.equal(s.error, "ksef_secrets_lost");
  });

  test("outside production a missing key is made up and kept next to the local database", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sierra-key-"));
    const { SECRETS_KEY, PGLITE_DIR } = process.env;
    delete process.env.SECRETS_KEY;
    process.env.PGLITE_DIR = path.join(dir, "pg");
    try {
      const { seal, unseal } = await import("../src/core/secrets.js");
      const sealed = seal("geheim", "x");
      assert.ok(existsSync(path.join(dir, "secrets.key")));
      assert.equal(unseal(sealed, "x"), "geheim");
      assert.throws(() => unseal({ ...sealed, keyId: "missing" }, "x"), /not configured/);
    } finally {
      process.env.SECRETS_KEY = SECRETS_KEY;
      process.env.PGLITE_DIR = PGLITE_DIR;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the daily run", () => {
  test("puts every farm due in the queue, one at a time; not those that must reconnect", async () => {
    await owner.ok("PUT", `${a}/ksef`, { nip: NIP, token: fake.token(NIP), from: day(-1) });
    await sync.syncIdle();
    fake.addInvoice(NIP, fuel("DAILY/1"), "4124260808");
    process.env.KSEF_SYNC_DELAY_MS = "0";
    process.env.KSEF_SYNC_HOURS = "0";
    const logged: string[] = [];
    sync.startKsefSync({ info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) });
    for (let i = 0; i < 100 && !(await list()).some((x) => x.number === "DAILY/1"); i++) await new Promise((r) => setTimeout(r, 20));
    await sync.syncIdle();
    assert.ok((await list()).some((x) => x.number === "DAILY/1"));
    assert.ok(logged.some((m) => /1 new invoice/.test(m)));
    assert.deepEqual(await sync.syncFarm("no-such-farm"), { result: "not_connected", imported: 0 });
    process.env.KSEF_SYNC = "off";
    sync.startKsefSync({ info: () => undefined, warn: () => undefined, error: () => undefined });
    delete process.env.KSEF_SYNC;
  });
});
