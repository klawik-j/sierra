import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, app, injectClient, PASSWORD, signIn, signUp, startApp, stopApp, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let owner: Client, admin: Client, worker: Client, ownerB: Client;
let orgA: string, orgB: string, a: string;
let ids: { owner: string; admin: string; worker: string };

before(async () => {
  await startApp();
  const farm = await signUp("mi-owner@example.com", "Olga Owner", "Members Farm");
  owner = farm.c;
  orgA = farm.orgId;
  a = `/api/o/${orgA}`;
  const ad = await addMember(owner, orgA, "mi-admin@example.com", "Adam Admin", "admin");
  const wo = await addMember(owner, orgA, "mi-worker@example.com", "Wanda Worker", "employee");
  admin = ad.c;
  worker = wo.c;
  ids = { owner: farm.userId, admin: ad.userId, worker: wo.userId };
  const b = await signUp("mi-owner-b@example.com", "Bob Other", "Other Farm");
  ownerB = b.c;
  orgB = b.orgId;
});

after(stopApp);

type Member = { userId: string; name: string; email: string; phone: string | null; role: string; active: boolean };
const members = async (c: Client = owner, org = orgA): Promise<Member[]> => (await c.ok("GET", `/api/o/${org}/bootstrap`)).members;
const member = async (userId: string) => (await members()).find((m) => m.userId === userId);
const loginStatus = async (email: string, password = PASSWORD) => (await injectClient(app).call("POST", "/api/auth/login", { email, password })).status;

describe("members", () => {
  test("a new member gets an account with the given name, phone and role and the manager's language", async () => {
    const { userId } = await admin.ok("POST", `${a}/members`, { email: "  MI-Fresh@Example.com ", name: " Freddy Fresh ", password: PASSWORD, role: "employee", phone: " 600 100 200 " });
    assert.deepEqual(await member(userId), { userId, name: "Freddy Fresh", email: "mi-fresh@example.com", phone: "600 100 200", role: "employee", active: true });
    const fresh = await signIn("mi-fresh@example.com");
    const me = await fresh.ok("GET", "/api/me");
    assert.equal(me.user.locale, "pl");
    assert.deepEqual(me.memberships.map((m: { orgId: string; role: string }) => [m.orgId, m.role]), [[orgA, "employee"]]);

    for (const [patch, path] of [[{ password: "short" }, "password"], [{ role: "boss" }, "role"], [{ email: "nope" }, "email"], [{ name: "" }, "name"]] as [object, string][]) {
      const res = await owner.call("POST", `${a}/members`, { email: "mi-invalid@example.com", name: "Invalid", password: PASSWORD, role: "employee", ...patch });
      assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", [path]]);
    }
    assert.equal(await loginStatus("mi-invalid@example.com"), 401);
  });

  test("adding an e-mail that already has an account joins that account without changing its name or password", async () => {
    const xena = await signUp("mi-xena@example.com", "Xena Existing", "Xena Farm");
    const before = (await members()).length;
    const res = await owner.ok("POST", `${a}/members`, { email: "MI-Xena@example.com", name: "Somebody Else", password: "another-password", role: "admin", phone: "999" });
    assert.equal(res.userId, xena.userId);

    assert.equal(await loginStatus("mi-xena@example.com", "another-password"), 401, "the password typed by the manager is ignored");
    assert.equal(await loginStatus("mi-xena@example.com"), 200);
    const me = await xena.c.ok("GET", "/api/me");
    assert.deepEqual({ name: me.user.name, phone: me.user.phone }, { name: "Xena Existing", phone: null });
    assert.deepEqual(me.memberships.map((m: { orgId: string; role: string }) => [m.orgId, m.role]).sort(), [[orgA, "admin"], [xena.orgId, "owner"]].sort());
    assert.equal((await members()).length, before + 1);
    assert.deepEqual(await member(xena.userId), { userId: xena.userId, name: "Xena Existing", email: "mi-xena@example.com", phone: null, role: "admin", active: true });
    assert.equal((await xena.c.ok("GET", `${a}/bootstrap`)).role, "admin", "the session they already had now reaches the farm");
    assert.equal((await owner.call("GET", `/api/o/${xena.orgId}/bootstrap`)).status, 404, "it does not work the other way round");
  });

  test("adding someone who is already a member is refused; a deactivated member is reactivated instead", async () => {
    const again = { email: "mi-worker@example.com", name: "Wanda Again", password: "another-password", role: "admin" };
    const dup = await owner.call("POST", `${a}/members`, again);
    assert.deepEqual([dup.status, dup.body.error], [409, "already_member"]);
    assert.deepEqual([(await member(ids.worker))?.role, (await member(ids.worker))?.name], ["employee", "Wanda Worker"]);

    await admin.ok("PATCH", `${a}/members/${ids.worker}`, { active: false });
    assert.equal((await worker.call("GET", `${a}/tickets`)).status, 404);
    const gone = await owner.call("POST", `${a}/members`, again);
    assert.deepEqual([gone.status, gone.body.error], [409, "already_member"]);
    assert.equal((await member(ids.worker))?.active, false, "the deactivated person is still listed");

    await admin.ok("PATCH", `${a}/members/${ids.worker}`, { active: true });
    assert.deepEqual([(await member(ids.worker))?.active, (await member(ids.worker))?.role], [true, "employee"]);
    assert.equal((await worker.call("GET", `${a}/tickets`)).status, 200);
    assert.equal(await loginStatus("mi-worker@example.com"), 200, "their password was never touched");
  });

  test("role changes take effect immediately", async () => {
    const asset = { kind: "machine", name: "Promotion tractor", type: "tractor" };
    assert.equal((await worker.call("POST", `${a}/assets`, asset)).status, 403);
    await admin.ok("PATCH", `${a}/members/${ids.worker}`, { role: "admin" });
    assert.equal((await worker.ok("GET", `${a}/bootstrap`)).role, "admin");
    assert.equal((await worker.call("POST", `${a}/assets`, asset)).status, 200);
    assert.equal((await worker.call("GET", `${a}/invitations`)).status, 200);

    await owner.ok("PATCH", `${a}/members/${ids.worker}`, {});
    assert.equal((await member(ids.worker))?.role, "admin", "an empty change changes nothing");
    await owner.ok("PATCH", `${a}/members/${ids.worker}`, { role: "employee" });
    assert.equal((await worker.ok("GET", `${a}/bootstrap`)).role, "employee");
    assert.equal((await worker.call("POST", `${a}/assets`, asset)).status, 403);
    assert.equal((await worker.call("GET", `${a}/invitations`)).status, 403);

    const bad = await owner.call("PATCH", `${a}/members/${ids.worker}`, { role: "boss" });
    assert.deepEqual([bad.status, bad.body.error, bad.body.issues[0].path], [400, "validation", "role"]);
    const unknown = await owner.call("PATCH", `${a}/members/no-such-user`, { role: "admin" });
    assert.deepEqual([unknown.status, unknown.body.error], [404, "not_found"]);
    const foreign = await ownerB.call("PATCH", `/api/o/${orgB}/members/${ids.worker}`, { role: "admin" });
    assert.deepEqual([foreign.status, foreign.body.error], [404, "not_found"], "members of another farm cannot be changed through one's own");
    assert.equal((await member(ids.worker))?.role, "employee");
  });

  test("a farm may have several owners; one may step down but the last active one may not", async () => {
    const first = await signUp("mi-first-owner@example.com", "Fay First", "Shared Farm");
    const f = `/api/o/${first.orgId}`;
    const second = await addMember(first.c, first.orgId, "mi-second-owner@example.com", "Sam Second", "owner");
    assert.equal((await second.c.ok("GET", `${f}/bootstrap`)).role, "owner");

    // a deactivated owner does not count
    await first.c.ok("PATCH", `${f}/members/${second.userId}`, { active: false });
    assert.equal((await first.c.call("PATCH", `${f}/members/${first.userId}`, { role: "admin" })).body.error, "last_owner");
    await first.c.ok("PATCH", `${f}/members/${second.userId}`, { active: true });

    await first.c.ok("PATCH", `${f}/members/${first.userId}`, { role: "admin" });
    assert.equal((await first.c.ok("GET", `${f}/bootstrap`)).role, "admin");
    assert.equal((await first.c.call("PATCH", f, { name: "Renamed by a former owner" })).status, 403);
    assert.equal((await first.c.call("PATCH", `${f}/members/${second.userId}`, { role: "admin" })).status, 403);

    for (const change of [{ role: "admin" }, { role: "employee" }, { active: false }]) {
      const res = await second.c.call("PATCH", `${f}/members/${second.userId}`, change);
      assert.deepEqual([res.status, res.body.error], [400, "last_owner"], JSON.stringify(change));
    }
    await second.c.ok("PATCH", `${f}/members/${second.userId}`, { role: "owner", active: true });
    const boot = await second.c.ok("GET", `${f}/bootstrap`);
    assert.deepEqual([boot.role, boot.org.name], ["owner", "Shared Farm"]);
  });

  test("a manager cannot set their own password through the members endpoint", async () => {
    for (const [c, id, email] of [[owner, ids.owner, "mi-owner@example.com"], [admin, ids.admin, "mi-admin@example.com"]] as [Client, string, string][]) {
      const res = await c.call("POST", `${a}/members/${id}/password`, { password: "sneaky-new-password" });
      assert.deepEqual([res.status, res.body.error], [400, "validation"], email);
      assert.equal(await loginStatus(email, "sneaky-new-password"), 401, email);
      assert.equal(await loginStatus(email), 200, email);
      assert.equal((await c.call("GET", "/api/me")).status, 200, "and they stay signed in");
    }
    const temp = await addMember(owner, orgA, "mi-forgetful@example.com", "Fred Forgetful", "employee");
    await admin.ok("POST", `${a}/members/${temp.userId}/password`, { password: "temporary-password" });
    assert.equal(await loginStatus("mi-forgetful@example.com", "temporary-password"), 200);
    await owner.ok("POST", "/api/me/password", { current: PASSWORD, next: "owner-new-password" });
    await owner.ok("POST", "/api/me/password", { current: "owner-new-password", next: PASSWORD });
  });
});
