import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { app, day, injectClient, multipart, PASSWORD, signUp, startApp, stopApp, type Client } from "./helpers.js";

let owner: Client;
let orgId: string, ownerId: string, o: string;

before(async () => {
  await startApp();
  ({ c: owner, orgId, userId: ownerId } = await signUp("platform-owner@example.com", "Petra Platform", "Platform Farm"));
  o = `/api/o/${orgId}`;
});

after(stopApp);

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

/** A request exactly as given: no cookie jar and no X-Requested-With unless the caller adds them. */
async function raw(method: Method, url: string, headers: Record<string, string> = {}, payload?: string | Buffer | object) {
  const res = await app.inject({ method, url, headers, payload });
  return { status: res.statusCode, error: String(res.headers["content-type"]).includes("json") ? (res.json().error as string | undefined) : undefined, res };
}

describe("health", () => {
  test("the health check is public and names the database and storage in use", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), {
      ok: true,
      db: process.env.TEST_DATABASE_URL?.trim() ? "postgres" : "pglite (memory)",
      storage: process.env.TEST_STORAGE === "s3" ? "s3" : "fs",
    });
  });
});

describe("CSRF protection", () => {
  test("every non-GET request needs the X-Requested-With header, even with a valid session", async () => {
    const ticket = (await owner.ok("POST", `${o}/tickets`, { title: "Untouched by forged requests" })).id;
    const today = day(0);
    const contact = (await owner.ok("POST", `${o}/contacts`, { name: "Untouched contact" })).id;
    const { token } = await owner.ok("POST", `${o}/invitations`, { role: "employee" });
    const cookie = { cookie: owner.cookie };
    const json = { ...cookie, "content-type": "application/json" };
    const file = multipart({ ownerType: "ticket", ownerId: ticket }, { name: "x.pdf", type: "application/pdf", data: Buffer.from("%PDF-1.4\n") });

    const forged: [Method, string, Record<string, string>, (string | Buffer)?][] = [
      ["POST", "/api/auth/login", json, JSON.stringify({ email: "platform-owner@example.com", password: PASSWORD })],
      ["POST", "/api/auth/register", json, JSON.stringify({ email: "forged@example.com", password: PASSWORD, name: "Forged", orgName: "Forged Farm" })],
      ["POST", "/api/auth/logout", cookie],
      ["POST", `/api/invitations/${token}/accept`, json, JSON.stringify({ email: "forged-invite@example.com", name: "Forged", password: PASSWORD })],
      ["PATCH", "/api/me", json, JSON.stringify({ name: "Forged Name", locale: "en" })],
      ["POST", "/api/me/password", json, JSON.stringify({ current: PASSWORD, next: "forged-password" })],
      ["POST", "/api/orgs", json, JSON.stringify({ name: "Forged Farm" })],
      ["PATCH", o, json, JSON.stringify({ name: "Forged Farm" })],
      ["POST", `${o}/tickets`, json, JSON.stringify({ title: "Forged ticket" })],
      ["PATCH", `${o}/tickets/${ticket}`, json, JSON.stringify({ title: "Forged title" })],
      ["DELETE", `${o}/tickets/${ticket}`, cookie],
      ["PUT", `${o}/worktime/${ownerId}/${today}`, json, JSON.stringify({ minutes: 60 })],
      ["DELETE", `${o}/contacts/${contact}`, cookie],
      ["POST", `${o}/files`, { ...cookie, ...file.headers }, file.payload],
      ["POST", `${o}/notifications/read`, json, "{}"],
      ["DELETE", "/api/no-such-route", cookie],
    ];
    for (const [method, url, headers, payload] of forged) {
      const res = await raw(method, url, headers, payload);
      assert.deepEqual([res.status, res.error], [403, "csrf"], `${method} ${url}`);
      assert.equal(res.res.headers["set-cookie"], undefined, `${method} ${url}`);
    }

    // nothing happened
    const me = await owner.ok("GET", "/api/me");
    assert.equal(me.user.name, "Petra Platform");
    assert.deepEqual(me.memberships.map((m: { orgName: string }) => m.orgName), ["Platform Farm"]);
    const detail = await owner.ok("GET", `${o}/tickets/${ticket}`);
    assert.deepEqual({ title: detail.title, files: detail.files.length }, { title: "Untouched by forged requests", files: 0 });
    assert.deepEqual((await owner.ok("GET", `${o}/tickets`)).map((t: { title: string }) => t.title), ["Untouched by forged requests"]);
    assert.deepEqual((await owner.ok("GET", `${o}/contacts`)).map((c: { id: string }) => c.id), [contact]);
    assert.equal((await owner.ok("GET", `${o}/worktime?from=${today}&to=${today}`)).days.length, 0);
    assert.equal((await injectClient(app).call("POST", "/api/auth/login", { email: "forged@example.com", password: PASSWORD })).status, 401);
    assert.equal((await injectClient(app).ok("GET", `/api/invitations/${token}`)).orgName, "Platform Farm", "the invitation is still open");

    // the same requests with the header go through, whatever its value
    const sent = await raw("PATCH", `${o}/tickets/${ticket}`, { ...json, "x-requested-with": "XMLHttpRequest" }, JSON.stringify({ title: "Edited by the app" }));
    assert.equal(sent.status, 200);
    assert.equal((await owner.ok("GET", `${o}/tickets/${ticket}`)).title, "Edited by the app");
    assert.equal((await raw("DELETE", `${o}/contacts/${contact}`, { ...cookie, "x-requested-with": "sierra" })).status, 200);
    assert.deepEqual(await owner.ok("GET", `${o}/contacts`), []);
  });

  test("reading needs no header", async () => {
    const res = await raw("GET", "/api/me", { cookie: owner.cookie });
    assert.equal(res.status, 200);
    assert.equal(res.res.json().user.id, ownerId);
    assert.equal((await raw("GET", `${o}/tickets`, { cookie: owner.cookie })).status, 200);
    assert.equal((await raw("GET", "/api/auth/config")).status, 200);
  });
});

describe("sign-in is required", () => {
  test("everything except login, registration, invitations and health needs a session", async () => {
    const anon = injectClient(app);
    const closed: [Method, string, object?][] = [
      ["GET", "/api/me"],
      ["PATCH", "/api/me", { name: "x", locale: "pl" }],
      ["POST", "/api/me/password", { current: PASSWORD, next: "password-next" }],
      ["POST", "/api/orgs", { name: "x" }],
      ["GET", `${o}/bootstrap`],
      ["GET", `${o}/tickets`],
      ["POST", `${o}/tickets`, { title: "x" }],
      ["GET", `${o}/assets`],
      ["GET", `${o}/contacts`],
      ["GET", `${o}/notes`],
      ["GET", `${o}/activity`],
      ["GET", `${o}/notifications`],
      ["GET", `${o}/invitations`],
      ["GET", `${o}/worktime?from=${day(0)}&to=${day(0)}`],
      ["GET", `${o}/files/some-id/original`],
      ["GET", "/api/no-such-route"],
    ];
    for (const [method, url, body] of closed) {
      const res = await anon.call(method, url, body);
      assert.deepEqual([res.status, res.body.error], [401, "unauthorized"], `${method} ${url}`);
    }
    for (const url of ["/api/health", "/api/auth/config"]) assert.equal((await anon.call("GET", url)).status, 200, url);
    assert.equal((await owner.call("GET", `${o}/bootstrap`)).status, 200);
  });
});

describe("error answers", () => {
  test("a malformed JSON body is a 400 bad_request and changes nothing", async () => {
    const headers = { "content-type": "application/json", "x-requested-with": "sierra" };
    const login = await raw("POST", "/api/auth/login", headers, '{"email":"platform-owner@example.com",');
    assert.deepEqual([login.status, login.error], [400, "bad_request"]);
    assert.equal(typeof login.res.json().message, "string");
    assert.equal(login.res.headers["set-cookie"], undefined);

    const before = (await owner.ok("GET", `${o}/tickets`)).length;
    const create = await raw("POST", `${o}/tickets`, { ...headers, cookie: owner.cookie }, '{"title": "Half a ticket"');
    assert.deepEqual([create.status, create.error], [400, "bad_request"]);
    const empty = await raw("POST", `${o}/tickets`, { ...headers, cookie: owner.cookie }, "");
    assert.deepEqual([empty.status, empty.error], [400, "bad_request"]);
    assert.equal((await owner.ok("GET", `${o}/tickets`)).length, before);

    const good = await raw("POST", `${o}/tickets`, { ...headers, cookie: owner.cookie }, '{"title": "A whole ticket"}');
    assert.equal(good.status, 200);
    assert.equal((await owner.ok("GET", `${o}/tickets/${good.res.json().id}`)).title, "A whole ticket");
  });

  test("a body that is not an object fails validation instead of crashing", async () => {
    for (const payload of ["[]", '"text"', "42", "null"]) {
      const res = await raw("POST", `${o}/contacts`, { "content-type": "application/json", "x-requested-with": "sierra", cookie: owner.cookie }, payload);
      assert.deepEqual([res.status, res.error], [400, "validation"], payload);
    }
    const missing = await owner.call("POST", `${o}/contacts`);
    assert.deepEqual([missing.status, missing.body.error], [400, "validation"]);
    assert.equal((await owner.call("POST", `${o}/contacts`, { name: "Valid contact" })).status, 200);
  });

  test("a JSON body above 1 MB is refused with 413 too_large", async () => {
    const big = await owner.call("POST", `${o}/notes`, { title: "Too big", body: "x".repeat(1024 * 1024) });
    assert.deepEqual([big.status, big.body.error], [413, "too_large"]);
    assert.ok(!(await owner.ok("GET", `${o}/notes`)).some((n: { title: string }) => n.title === "Too big"));

    const { id } = await owner.ok("POST", `${o}/notes`, { title: "Long but fine", body: "x".repeat(20000) });
    assert.equal((await owner.ok("GET", `${o}/notes`)).find((n: { id: string }) => n.id === id).body.length, 20000);
    const tooLong = await owner.call("POST", `${o}/notes`, { body: "x".repeat(20001) });
    assert.deepEqual([tooLong.status, tooLong.body.error, tooLong.body.issues[0].path, tooLong.body.issues[0].maximum], [400, "validation", "body", 20000]);
  });

  test("an unknown API route is a JSON 404 not_found for a signed-in user", async () => {
    for (const [method, url] of [
      ["GET", "/api/no-such-route"],
      ["POST", "/api/no-such-route"],
      ["GET", `${o}/no-such-list`],
      ["PUT", "/api/me"],
      ["DELETE", `${o}/bootstrap`],
      ["GET", "/api/"],
    ] as [Method, string][]) {
      const res = await owner.call(method, url);
      assert.deepEqual([res.status, res.body], [404, { error: "not_found", message: "Not found" }], `${method} ${url}`);
    }
    assert.equal((await owner.call("GET", `${o}/bootstrap`)).status, 200);
  });

  test("an unknown farm id is a 404 not_found, also for routes that do not exist", async () => {
    for (const url of ["/api/o/no-such-farm/bootstrap", "/api/o/no-such-farm/tickets", "/api/o/no-such-farm", "/api/o/no-such-farm/no-such-list"]) {
      const res = await owner.call("GET", url);
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], url);
    }
    const patch = await owner.call("PATCH", "/api/o/no-such-farm", { name: "x" });
    assert.deepEqual([patch.status, patch.body.error], [404, "not_found"]);
  });
});
