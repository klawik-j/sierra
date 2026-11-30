import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { app, daysLater, injectClient, PASSWORD, signIn, signUp, startApp, stopApp, type Client } from "./helpers.js";

let owner: Client;
let orgId: string, ownerId: string;

before(async () => {
  await startApp();
  ({ c: owner, orgId, userId: ownerId } = await signUp("auth-owner@example.com", "Olga Owner", "Auth Farm"));
});

after(stopApp);

/** A GET with exactly this cookie and nothing else: what a browser holding an old cookie would send. */
const meWith = (cookie: string) => app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
const categoryNames = async (c: Client, org: string) => (await c.ok("GET", `/api/o/${org}/bootstrap`)).categories.map((x: { name: string }) => x.name);

describe("registration and login", () => {
  test("registration normalises the e-mail, keeps the chosen language and signs the person in", async () => {
    const c = injectClient(app);
    const res = await c.call("POST", "/api/auth/register", { email: "  Mixed.Case@Example.COM ", password: PASSWORD, name: "  Eve English ", orgName: "English Farm", locale: "en" });
    assert.equal(res.status, 200);
    const cookie = String(res.headers["set-cookie"]);
    assert.match(cookie, /^sierra_session=[\w-]{20,};/);
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);

    const me = await c.ok("GET", "/api/me");
    assert.deepEqual({ email: me.user.email, name: me.user.name, phone: me.user.phone, locale: me.user.locale }, { email: "mixed.case@example.com", name: "Eve English", phone: null, locale: "en" });
    assert.deepEqual(me.memberships.map((m: { orgName: string; role: string }) => [m.orgName, m.role]), [["English Farm", "owner"]]);
    assert.deepEqual(await categoryNames(c, me.memberships[0].orgId), ["Repair", "Maintenance", "Inspection", "Field work", "Purchase", "Other"]);
    assert.deepEqual(await categoryNames(owner, orgId), ["Naprawa", "Konserwacja", "Przegląd", "Prace polowe", "Zakup", "Inne"], "Polish is the default language");

    // the e-mail is not case sensitive at login either
    const again = injectClient(app);
    await again.ok("POST", "/api/auth/login", { email: "MIXED.case@example.com", password: PASSWORD });
    assert.equal((await again.ok("GET", "/api/me")).user.id, me.user.id);
  });

  test("registration input is validated and a refused registration creates nothing", async () => {
    const base = { email: "refused@example.com", password: PASSWORD, name: "Refused", orgName: "Refused Farm" };
    const cases: [object, string][] = [
      [{ ...base, password: "short" }, "password"],
      [{ ...base, email: "not-an-email" }, "email"],
      [{ ...base, name: "   " }, "name"],
      [{ ...base, orgName: "" }, "orgName"],
      [{ ...base, locale: "de" }, "locale"],
    ];
    for (const [body, path] of cases) {
      const c = injectClient(app);
      const res = await c.call("POST", "/api/auth/register", body);
      assert.equal(res.status, 400, path);
      assert.equal(res.body.error, "validation", path);
      assert.deepEqual(res.body.issues.map((i: { path: string }) => i.path), [path]);
      assert.equal(c.cookie, "", "no session is started");
    }
    const short = await injectClient(app).call("POST", "/api/auth/register", { ...base, password: "short" });
    assert.deepEqual({ code: short.body.issues[0].code, minimum: short.body.issues[0].minimum }, { code: "too_small", minimum: 8 });
    assert.equal((await injectClient(app).call("POST", "/api/auth/login", { email: base.email, password: PASSWORD })).body.error, "invalid_credentials");

    await injectClient(app).ok("POST", "/api/auth/register", base);
    await signIn(base.email);
  });

  test("login answers the same for an unknown e-mail and a wrong password", async () => {
    const c = injectClient(app);
    const unknown = await c.call("POST", "/api/auth/login", { email: "nobody@example.com", password: PASSWORD });
    const wrong = await c.call("POST", "/api/auth/login", { email: "auth-owner@example.com", password: "password-wrong" });
    assert.deepEqual([unknown.status, unknown.body], [wrong.status, wrong.body]);
    assert.deepEqual([wrong.status, wrong.body.error], [401, "invalid_credentials"]);
    assert.equal(c.cookie, "");
    assert.equal((await c.call("GET", "/api/me")).status, 401);
    assert.equal((await c.call("POST", "/api/auth/login", { email: "auth-owner@example.com" })).body.error, "validation");

    await c.ok("POST", "/api/auth/login", { email: "auth-owner@example.com", password: PASSWORD });
    assert.equal((await c.ok("GET", "/api/me")).user.id, ownerId);
  });
});

describe("sign-up switch", () => {
  test("the public config reports that sign-up is open by default", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/config" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { allowSignup: true });
  });

  test("with sign-up closed nobody registers or starts a farm, but an invited person still joins", async () => {
    const newcomer = { email: "closed-door@example.com", password: PASSWORD, name: "Late Comer", orgName: "Late Farm" };
    const { token } = await owner.ok("POST", `/api/o/${orgId}/invitations`, { role: "employee" });
    const before = process.env.ALLOW_SIGNUP;
    process.env.ALLOW_SIGNUP = "false";
    try {
      const anon = injectClient(app);
      assert.deepEqual(await anon.ok("GET", "/api/auth/config"), { allowSignup: false });
      const reg = await anon.call("POST", "/api/auth/register", newcomer);
      assert.deepEqual([reg.status, reg.body.error], [403, "signup_disabled"]);
      assert.equal(anon.cookie, "");
      assert.equal((await anon.call("POST", "/api/auth/login", { email: newcomer.email, password: PASSWORD })).status, 401, "no account was created");

      const org = await owner.call("POST", "/api/orgs", { name: "Closed Farm" });
      assert.deepEqual([org.status, org.body.error], [403, "signup_disabled"]);
      assert.equal((await owner.ok("GET", "/api/me")).memberships.length, 1);

      // existing accounts keep working and the invitation link creates a brand-new account
      await signIn("auth-owner@example.com");
      const invited = injectClient(app);
      assert.deepEqual(await invited.ok("POST", `/api/invitations/${token}/accept`, { email: "invited-closed@example.com", name: "Ivy Invited", password: PASSWORD }), { orgId });
      const me = await invited.ok("GET", "/api/me");
      assert.equal(me.user.email, "invited-closed@example.com");
      assert.deepEqual(me.memberships.map((m: { orgId: string; role: string }) => [m.orgId, m.role]), [[orgId, "employee"]]);
    } finally {
      if (before === undefined) delete process.env.ALLOW_SIGNUP;
      else process.env.ALLOW_SIGNUP = before;
    }

    // open again: the very same requests succeed
    assert.deepEqual(await injectClient(app).ok("GET", "/api/auth/config"), { allowSignup: true });
    const late = injectClient(app);
    await late.ok("POST", "/api/auth/register", newcomer);
    assert.equal((await late.ok("GET", "/api/me")).memberships[0].orgName, "Late Farm");
    const { id } = await late.ok("POST", "/api/orgs", { name: "Opened Farm" });
    assert.ok((await late.ok("GET", "/api/me")).memberships.some((m: { orgId: string }) => m.orgId === id));
  });
});

describe("sessions", () => {
  test("logout ends that session only and the old cookie no longer works", async () => {
    const phone = await signIn("auth-owner@example.com");
    const laptop = await signIn("auth-owner@example.com");
    const old = phone.cookie;
    assert.notEqual(old, laptop.cookie);
    assert.equal((await meWith(old)).statusCode, 200);

    const out = await phone.call("POST", "/api/auth/logout");
    assert.equal(out.status, 200);
    assert.deepEqual(out.body, { ok: true });
    assert.match(String(out.headers["set-cookie"]), /^sierra_session=;/, "the browser is told to drop the cookie");
    assert.equal((await phone.call("GET", "/api/me")).status, 401);

    const replay = await meWith(old);
    assert.equal(replay.statusCode, 401, "the session is gone on the server, not just in the browser");
    assert.equal(replay.json().error, "unauthorized");
    assert.equal((await laptop.ok("GET", "/api/me")).user.id, ownerId, "other devices stay signed in");
    assert.equal((await owner.ok("GET", "/api/me")).user.id, ownerId);
  });

  test("logout without a session is harmless", async () => {
    const res = await injectClient(app).call("POST", "/api/auth/logout");
    assert.deepEqual([res.status, res.body], [200, { ok: true }]);
    assert.equal((await owner.ok("GET", "/api/me")).user.id, ownerId);
  });

  test("an unknown session cookie is not accepted", async () => {
    assert.equal((await meWith("sierra_session=not-a-real-session")).statusCode, 401);
    assert.equal((await meWith(`${owner.cookie}x`)).statusCode, 401);
    assert.equal((await meWith(owner.cookie)).statusCode, 200);
  });

  test("changing your own password signs out other sessions but keeps the current one", async () => {
    const { c: current, userId } = await signUp("pw-sessions@example.com", "Pat Password", "Password Farm");
    const other = await signIn("pw-sessions@example.com");
    const third = await signIn("pw-sessions@example.com");
    const bystander = await signIn("auth-owner@example.com");

    await other.ok("GET", "/api/me");
    await current.ok("POST", "/api/me/password", { current: PASSWORD, next: "password-next" });
    assert.equal((await current.ok("GET", "/api/me")).user.id, userId, "the device that changed it stays signed in");
    assert.equal((await other.call("GET", "/api/me")).status, 401);
    assert.equal((await third.call("GET", "/api/me")).status, 401);
    assert.equal((await bystander.call("GET", "/api/me")).status, 200, "other people's sessions are untouched");

    assert.equal((await injectClient(app).call("POST", "/api/auth/login", { email: "pw-sessions@example.com", password: PASSWORD })).body.error, "invalid_credentials");
    await signIn("pw-sessions@example.com", "password-next");

    const tooShort = await current.call("POST", "/api/me/password", { current: "password-next", next: "short" });
    assert.deepEqual([tooShort.status, tooShort.body.error, tooShort.body.issues[0].path], [400, "validation", "next"]);
    await signIn("pw-sessions@example.com", "password-next");
  });

  test("a session lasts 90 days", async () => {
    const c = await signIn("auth-owner@example.com");
    await daysLater(89, async () => assert.equal((await c.call("GET", "/api/me")).status, 200));
    await daysLater(91, async () => {
      const res = await c.call("GET", "/api/me");
      assert.deepEqual([res.status, res.body.error], [401, "unauthorized"]);
    });
    assert.equal((await c.call("GET", "/api/me")).status, 200);
  });
});

describe("profile", () => {
  test("a person updates their own name, phone and language", async () => {
    const { c, orgId: farm, userId } = await signUp("profile@example.com", "Paula Profile", "Profile Farm");
    assert.deepEqual(await c.ok("PATCH", "/api/me", { name: "  Paula Renamed ", phone: " +48 600 700 800 ", locale: "en" }), { ok: true });
    const me = await c.ok("GET", "/api/me");
    assert.deepEqual(me.user, { id: userId, email: "profile@example.com", name: "Paula Renamed", phone: "+48 600 700 800", locale: "en" });
    const member = (await c.ok("GET", `/api/o/${farm}/bootstrap`)).members[0];
    assert.deepEqual({ name: member.name, phone: member.phone }, { name: "Paula Renamed", phone: "+48 600 700 800" }, "the farm sees the new name");

    await c.ok("PATCH", "/api/me", { name: "Paula Renamed", phone: "", locale: "pl" });
    const cleared = (await c.ok("GET", "/api/me")).user;
    assert.deepEqual({ phone: cleared.phone, locale: cleared.locale }, { phone: null, locale: "pl" });
    assert.equal((await owner.ok("GET", "/api/me")).user.name, "Olga Owner", "nobody else is touched");
    await signIn("profile@example.com");
  });

  test("profile input is validated and needs a session", async () => {
    const { c } = await signUp("profile-bad@example.com", "Victor Valid", "Valid Farm");
    const cases: [object, string][] = [
      [{ name: "", locale: "pl" }, "name"],
      [{ name: "Victor", locale: "de" }, "locale"],
      [{ name: "Victor", locale: "pl", phone: "1".repeat(41) }, "phone"],
      [{ name: "x".repeat(121), locale: "pl" }, "name"],
    ];
    for (const [body, path] of cases) {
      const res = await c.call("PATCH", "/api/me", body);
      assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", [path]]);
    }
    const anon = await injectClient(app).call("PATCH", "/api/me", { name: "Ghost", locale: "pl" });
    assert.deepEqual([anon.status, anon.body.error], [401, "unauthorized"]);
    const user = (await c.ok("GET", "/api/me")).user;
    assert.deepEqual({ name: user.name, phone: user.phone, locale: user.locale }, { name: "Victor Valid", phone: null, locale: "pl" });
  });
});

describe("more farms", () => {
  test("an existing user starts another farm and becomes its owner", async () => {
    const { c, orgId: first, userId } = await signUp("two-farms@example.com", "Tessa Two", "First Farm");
    await c.ok("PATCH", "/api/me", { name: "Tessa Two", locale: "en" });
    const ticket = await c.ok("POST", `/api/o/${first}/tickets`, { title: "Stays in the first farm" });
    assert.equal(ticket.key, "FIR-1");

    const { id: second } = await c.ok("POST", "/api/orgs", { name: "  Żabi Staw " });
    assert.notEqual(second, first);
    const me = await c.ok("GET", "/api/me");
    assert.deepEqual(
      me.memberships.map((m: { orgId: string; orgName: string; role: string }) => [m.orgId, m.orgName, m.role]).sort(),
      [[first, "First Farm", "owner"], [second, "Żabi Staw", "owner"]].sort(),
    );

    const boot = await c.ok("GET", `/api/o/${second}/bootstrap`);
    assert.equal(boot.role, "owner");
    assert.equal(boot.org.ticketPrefix, "ZAB", "the ticket prefix comes from the farm's name without diacritics");
    assert.deepEqual(boot.members.map((m: { userId: string; role: string; active: boolean }) => [m.userId, m.role, m.active]), [[userId, "owner", true]]);
    assert.deepEqual(boot.categories.map((x: { name: string }) => x.name), ["Repair", "Maintenance", "Inspection", "Field work", "Purchase", "Other"], "categories follow the creator's language");
    assert.deepEqual(await c.ok("GET", `/api/o/${second}/tickets`), [], "the new farm starts empty");
    assert.equal((await c.ok("POST", `/api/o/${second}/tickets`, { title: "First of the second farm" })).key, "ZAB-1");
    assert.equal((await owner.call("GET", `/api/o/${second}/bootstrap`)).status, 404, "other people do not get in");

    const numeric = await c.ok("POST", "/api/orgs", { name: "12" });
    assert.equal((await c.ok("GET", `/api/o/${numeric.id}/bootstrap`)).org.ticketPrefix, "SRA", "a name without letters falls back to SRA");
  });

  test("a farm needs a name and its creator a session", async () => {
    const before = (await owner.ok("GET", "/api/me")).memberships.length;
    for (const body of [{ name: "" }, { name: "   " }, {}, { name: "x".repeat(121) }]) {
      const res = await owner.call("POST", "/api/orgs", body);
      assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", ["name"]]);
    }
    const anon = await injectClient(app).call("POST", "/api/orgs", { name: "Ghost Farm" });
    assert.deepEqual([anon.status, anon.body.error], [401, "unauthorized"]);
    assert.equal((await owner.ok("GET", "/api/me")).memberships.length, before);
  });
});
