import assert from "node:assert/strict";
import { after, before, describe, mock, test } from "node:test";
import { app, injectClient, PASSWORD, signUp, startApp, stopApp, type Client } from "./helpers.js";

/**
 * The app runs with three attempts a minute per address on the auth routes; nothing else in this file may log in.
 * The clock stands still unless a test moves it, so the one-minute window never runs out by itself.
 */
const LIMIT = 3;
const EMAIL = "limit-owner@example.com";
let owner: Client;
let orgId: string;

before(async () => {
  await startApp({ AUTH_RATE_LIMIT: String(LIMIT) });
  mock.timers.enable({ apis: ["Date"], now: Date.now() });
  ({ c: owner, orgId } = await signUp(EMAIL, "Lena Limit", "Limit Farm"));
});

after(async () => {
  mock.timers.reset();
  await stopApp();
});

/** The app trusts the proxy in front of it, so this is how a request from another address looks. */
const from = (ip: string) => ({ "x-forwarded-for": ip });

describe("rate limit on auth routes", () => {
  test("the attempt after the last allowed login is refused with 429 rate_limited, right password or not", async () => {
    const c = injectClient(app);
    const first = await c.call("POST", "/api/auth/login", { email: EMAIL, password: "wrong-password" });
    assert.deepEqual([first.status, first.body.error], [401, "invalid_credentials"]);
    assert.deepEqual([first.headers["x-ratelimit-limit"], first.headers["x-ratelimit-remaining"]], [String(LIMIT), String(LIMIT - 1)]);
    for (let attempt = 2; attempt <= LIMIT; attempt++) {
      const res = await c.call("POST", "/api/auth/login", { email: EMAIL, password: "wrong-password" });
      assert.deepEqual([res.status, res.headers["x-ratelimit-remaining"]], [401, String(LIMIT - attempt)], `attempt ${attempt}`);
    }

    const blocked = await c.call("POST", "/api/auth/login", { email: EMAIL, password: PASSWORD });
    assert.equal(blocked.status, 429);
    assert.deepEqual(blocked.body, { error: "rate_limited", message: "Too many attempts, try again in a minute" });
    assert.ok(Number(blocked.headers["retry-after"]) > 0 && Number(blocked.headers["retry-after"]) <= 60);
    assert.equal(blocked.headers["set-cookie"], undefined, "no session is handed out");
    assert.equal((await c.call("GET", "/api/me")).status, 401);
    assert.equal((await c.call("POST", "/api/auth/login", { email: EMAIL, password: PASSWORD })).status, 429, "and it stays closed");
  });

  test("the limit counts per address: someone else still signs in", async () => {
    const elsewhere = injectClient(app);
    const res = await elsewhere.call("POST", "/api/auth/login", { email: EMAIL, password: PASSWORD }, from("203.0.113.7"));
    assert.equal(res.status, 200);
    assert.equal((await elsewhere.ok("GET", "/api/me")).user.email, EMAIL);
  });

  test("only the auth routes are limited: a signed-in person keeps working", async () => {
    assert.equal((await injectClient(app).call("POST", "/api/auth/login", { email: EMAIL, password: PASSWORD })).status, 429);
    for (let i = 0; i < LIMIT * 3; i++) assert.equal((await owner.call("GET", "/api/me")).status, 200);
    for (let i = 0; i < LIMIT * 3; i++) await owner.ok("POST", `/api/o/${orgId}/tickets`, { title: `Ticket ${i + 1}` });
    assert.equal((await owner.ok("GET", `/api/o/${orgId}/tickets`)).length, LIMIT * 3);
    assert.equal((await injectClient(app).call("GET", "/api/auth/config")).status, 200);
    assert.equal((await injectClient(app).call("POST", "/api/auth/logout")).status, 200);
  });

  test("registration has its own budget of attempts", async () => {
    const ip = from("203.0.113.20");
    const person = (n: number) => ({ email: `limit-new-${n}@example.com`, password: PASSWORD, name: `New ${n}`, orgName: `New Farm ${n}` });
    for (let n = 1; n <= LIMIT; n++) assert.equal((await injectClient(app).call("POST", "/api/auth/register", person(n), ip)).status, 200, `registration ${n}`);
    const blocked = await injectClient(app).call("POST", "/api/auth/register", person(LIMIT + 1), ip);
    assert.deepEqual([blocked.status, blocked.body.error], [429, "rate_limited"]);

    // the refused registration created nothing; the earlier ones did
    const check = from("203.0.113.21");
    assert.equal((await injectClient(app).call("POST", "/api/auth/login", { email: person(LIMIT + 1).email, password: PASSWORD }, check)).status, 401);
    assert.equal((await injectClient(app).call("POST", "/api/auth/login", { email: person(LIMIT).email, password: PASSWORD }, check)).status, 200);
  });

  test("guessing the current password and accepting invitations are limited the same way", async () => {
    const ip = from("203.0.113.30");
    for (let n = 1; n <= LIMIT; n++) {
      const res = await owner.call("POST", "/api/me/password", { current: "wrong-guess", next: "password-next" }, ip);
      assert.deepEqual([res.status, res.body.error], [400, "wrong_password"], `guess ${n}`);
    }
    const guess = await owner.call("POST", "/api/me/password", { current: PASSWORD, next: "password-next" }, ip);
    assert.deepEqual([guess.status, guess.body.error], [429, "rate_limited"]);
    assert.equal((await injectClient(app).call("POST", "/api/auth/login", { email: EMAIL, password: PASSWORD }, from("203.0.113.31"))).status, 200, "the password was not changed");

    const { token } = await owner.ok("POST", `/api/o/${orgId}/invitations`, { role: "employee" });
    const visitor = from("203.0.113.40");
    for (let n = 1; n <= LIMIT; n++) {
      const res = await injectClient(app).call("POST", "/api/invitations/no-such-token/accept", {}, visitor);
      assert.deepEqual([res.status, res.body.error], [404, "invite_invalid"], `try ${n}`);
    }
    const joiner = { email: "limit-joiner@example.com", name: "Jo Joiner", password: PASSWORD };
    const blocked = await injectClient(app).call("POST", `/api/invitations/${token}/accept`, joiner, visitor);
    assert.deepEqual([blocked.status, blocked.body.error], [429, "rate_limited"]);
    assert.equal((await injectClient(app).call("GET", `/api/invitations/${token}`, undefined, visitor)).status, 200, "looking at an invitation is not limited and it is still open");

    const accepted = injectClient(app);
    await accepted.ok("POST", `/api/invitations/${token}/accept`, joiner);
    assert.equal((await accepted.ok("GET", "/api/me")).memberships[0].orgId, orgId);
  });

  test("a minute after the first attempt the address may try again", async () => {
    const ip = from("203.0.113.50");
    const attempt = (password: string) => injectClient(app).call("POST", "/api/auth/login", { email: EMAIL, password }, ip);
    for (let n = 1; n <= LIMIT; n++) assert.equal((await attempt("wrong-password")).status, 401, `attempt ${n}`);
    assert.equal((await attempt(PASSWORD)).status, 429);

    mock.timers.tick(59_000);
    const early = await attempt(PASSWORD);
    assert.deepEqual([early.status, early.body.error, early.headers["retry-after"]], [429, "rate_limited", "1"]);

    mock.timers.tick(1_000);
    const later = await attempt(PASSWORD);
    assert.deepEqual([later.status, later.headers["x-ratelimit-remaining"]], [200, String(LIMIT - 1)]);
  });
});
