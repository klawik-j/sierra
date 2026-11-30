import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, app, daysLater, injectClient, PASSWORD, signUp, startApp, stopApp, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let owner: Client, admin: Client, worker: Client, ownerB: Client;
let orgA: string, orgB: string, a: string;

before(async () => {
  await startApp();
  const farm = await signUp("mi-owner@example.com", "Olga Owner", "Members Farm");
  owner = farm.c;
  orgA = farm.orgId;
  a = `/api/o/${orgA}`;
  admin = (await addMember(owner, orgA, "mi-admin@example.com", "Adam Admin", "admin")).c;
  worker = (await addMember(owner, orgA, "mi-worker@example.com", "Wanda Worker", "employee")).c;
  const b = await signUp("mi-owner-b@example.com", "Bob Other", "Other Farm");
  ownerB = b.c;
  orgB = b.orgId;
});

after(stopApp);

type Member = { userId: string; name: string; email: string; phone: string | null; role: string; active: boolean };
const members = async (c: Client = owner, org = orgA): Promise<Member[]> => (await c.ok("GET", `/api/o/${org}/bootstrap`)).members;
const openInvitations = async (c: Client = owner): Promise<{ id: string; token: string; email: string | null; role: string; createdAt: string; expiresAt: string }[]> => c.ok("GET", `${a}/invitations`);
const loginStatus = async (email: string, password = PASSWORD) => (await injectClient(app).call("POST", "/api/auth/login", { email, password })).status;

describe("invitations", () => {
  test("an invitation shows the farm, the role and the inviter to whoever holds the link", async () => {
    const plain = await admin.ok("POST", `${a}/invitations`, { role: "employee", email: null });
    const named = await owner.ok("POST", `${a}/invitations`, { role: "owner", email: " MI-Invited@Example.com " });
    const anon = injectClient(app);
    assert.deepEqual(await anon.ok("GET", `/api/invitations/${plain.token}`), { orgName: "Members Farm", role: "employee", email: null, invitedBy: "Adam Admin" });
    assert.deepEqual(await anon.ok("GET", `/api/invitations/${named.token}`), { orgName: "Members Farm", role: "owner", email: "mi-invited@example.com", invitedBy: "Olga Owner" });
    assert.notEqual(plain.token, named.token);
    assert.ok(plain.token.length >= 32, "the token is long enough to be a secret");

    for (const [body, path] of [[{ role: "boss" }, "role"], [{}, "role"], [{ role: "employee", email: "nope" }, "email"]] as [object, string][]) {
      const res = await owner.call("POST", `${a}/invitations`, body);
      assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", [path]]);
    }
    await owner.ok("DELETE", `${a}/invitations/${plain.id}`);
    await owner.ok("DELETE", `${a}/invitations/${named.id}`);
  });

  test("listing shows only open invitations, newest first, and only to managers", async () => {
    assert.deepEqual(await openInvitations(), []);
    const first = await owner.ok("POST", `${a}/invitations`, { role: "employee" });
    const second = await admin.ok("POST", `${a}/invitations`, { role: "admin", email: "mi-listed@example.com" });
    const third = await owner.ok("POST", `${a}/invitations`, { role: "employee" });

    const list = await openInvitations(admin);
    assert.deepEqual(list.map((i) => i.id).sort(), [first.id, second.id, third.id].sort());
    assert.deepEqual(list.map((i) => i.createdAt), list.map((i) => i.createdAt).sort().reverse());
    const listed = list.find((i) => i.id === second.id);
    assert.deepEqual({ token: listed?.token, email: listed?.email, role: listed?.role }, { token: second.token, email: "mi-listed@example.com", role: "admin" });
    assert.ok(list.every((i) => i.expiresAt > i.createdAt));

    const forbidden = await worker.call("GET", `${a}/invitations`);
    assert.deepEqual([forbidden.status, forbidden.body.error], [403, "forbidden"]);
    assert.deepEqual(await ownerB.ok("GET", `/api/o/${orgB}/invitations`), [], "another farm does not see them");

    await injectClient(app).ok("POST", `/api/invitations/${third.token}/accept`, { email: "mi-third@example.com", name: "Theo Third", password: PASSWORD });
    assert.deepEqual((await openInvitations()).map((i) => i.id).sort(), [first.id, second.id].sort(), "an accepted invitation is no longer open");
    await owner.ok("DELETE", `${a}/invitations/${first.id}`);
    await owner.ok("DELETE", `${a}/invitations/${second.id}`);
    assert.deepEqual(await openInvitations(), []);
  });

  test("revoking an invitation makes its link invalid", async () => {
    const inv = await owner.ok("POST", `${a}/invitations`, { role: "employee" });
    const joiner = { email: "mi-revoked@example.com", name: "Rita Revoked", password: PASSWORD };

    const byEmployee = await worker.call("DELETE", `${a}/invitations/${inv.id}`);
    assert.deepEqual([byEmployee.status, byEmployee.body.error], [403, "forbidden"]);
    await ownerB.ok("DELETE", `/api/o/${orgB}/invitations/${inv.id}`);
    assert.equal((await injectClient(app).ok("GET", `/api/invitations/${inv.token}`)).orgName, "Members Farm", "neither an employee nor another farm can revoke it");

    assert.deepEqual(await admin.ok("DELETE", `${a}/invitations/${inv.id}`), { ok: true });
    assert.deepEqual(await openInvitations(), []);
    const info = await injectClient(app).call("GET", `/api/invitations/${inv.token}`);
    assert.deepEqual([info.status, info.body.error], [404, "invite_invalid"]);
    const accept = await injectClient(app).call("POST", `/api/invitations/${inv.token}/accept`, joiner);
    assert.deepEqual([accept.status, accept.body.error], [404, "invite_invalid"]);
    assert.equal(await loginStatus(joiner.email), 401, "no account was created");
    assert.ok(!(await members()).some((m) => m.email === joiner.email));
  });

  test("unknown, used and expired invitation links are refused with invite_invalid", async () => {
    const refused = async (token: string, why: string) => {
      const c = injectClient(app);
      const info = await c.call("GET", `/api/invitations/${token}`);
      assert.deepEqual([info.status, info.body.error], [404, "invite_invalid"], why);
      const accept = await c.call("POST", `/api/invitations/${token}/accept`, { email: "mi-too-late@example.com", name: "Tom Too-Late", password: PASSWORD });
      assert.deepEqual([accept.status, accept.body.error], [404, "invite_invalid"], why);
      assert.equal(c.cookie, "", why);
      const signedIn = await ownerB.call("POST", `/api/invitations/${token}/accept`, {});
      assert.deepEqual([signedIn.status, signedIn.body.error], [404, "invite_invalid"], why);
    };
    await refused("no-such-token", "unknown");

    const used = await owner.ok("POST", `${a}/invitations`, { role: "employee" });
    await injectClient(app).ok("POST", `/api/invitations/${used.token}/accept`, { email: "mi-used@example.com", name: "Una Used", password: PASSWORD });
    await refused(used.token, "used");

    const inv = await owner.ok("POST", `${a}/invitations`, { role: "employee" });
    await daysLater(13, async () => {
      assert.equal((await injectClient(app).ok("GET", `/api/invitations/${inv.token}`)).role, "employee", "valid for two weeks");
      assert.deepEqual((await openInvitations(admin)).map((i) => i.id), [inv.id]);
    });
    await daysLater(15, async () => {
      await refused(inv.token, "expired");
      assert.deepEqual(await openInvitations(admin), [], "expired invitations are not listed");
    });

    assert.equal(await loginStatus("mi-too-late@example.com"), 401, "none of the refused attempts created an account");
    assert.equal((await ownerB.ok("GET", "/api/me")).memberships.length, 1);
    const inTime = injectClient(app);
    await inTime.ok("POST", `/api/invitations/${inv.token}/accept`, { email: "mi-in-time@example.com", name: "Ina In-Time", password: PASSWORD });
    assert.deepEqual((await inTime.ok("GET", "/api/me")).memberships.map((m: { orgId: string; role: string }) => [m.orgId, m.role]), [[orgA, "employee"]]);
  });

  test("a failed attempt to accept keeps the link open; a person with an account signs in first", async () => {
    const inv = await owner.ok("POST", `${a}/invitations`, { role: "admin" });
    const anon = injectClient(app);
    for (const [body, path] of [[{ email: "mi-new@example.com", name: "Nina New", password: "short" }, "password"], [{ email: "mi-new@example.com", password: PASSWORD }, "name"], [{}, "email"]] as [object, string][]) {
      const res = await anon.call("POST", `/api/invitations/${inv.token}/accept`, body);
      assert.deepEqual([res.status, res.body.error, res.body.issues[0].path], [400, "validation", path]);
    }
    const taken = await anon.call("POST", `/api/invitations/${inv.token}/accept`, { email: "MI-Owner-B@example.com", name: "Not Bob", password: "another-password" });
    assert.deepEqual([taken.status, taken.body.error], [409, "email_taken"]);
    assert.equal(await loginStatus("mi-owner-b@example.com", "another-password"), 401);
    assert.equal(await loginStatus("mi-new@example.com"), 401);
    assert.equal((await ownerB.call("GET", `${a}/bootstrap`)).status, 404, "nobody joined yet");
    assert.deepEqual((await openInvitations()).map((i) => i.id), [inv.id]);

    assert.deepEqual(await ownerB.ok("POST", `/api/invitations/${inv.token}/accept`, {}), { orgId: orgA });
    assert.equal((await ownerB.ok("GET", `${a}/bootstrap`)).role, "admin");
    assert.equal((await ownerB.ok("GET", "/api/me")).user.name, "Bob Other");
    assert.deepEqual(await openInvitations(), []);
  });

  test("an invitation never changes the role of someone who is already in the farm", async () => {
    const before = await members();
    const inv = await owner.ok("POST", `${a}/invitations`, { role: "admin" });
    await worker.call("POST", `/api/invitations/${inv.token}/accept`, {});
    assert.equal((await worker.ok("GET", `${a}/bootstrap`)).role, "employee");
    assert.equal((await worker.call("GET", `${a}/invitations`)).status, 403, "no admin rights were gained");
    assert.deepEqual(await members(), before, "the member list is exactly as it was");
    assert.deepEqual((await worker.ok("GET", "/api/me")).memberships.map((m: { orgId: string; role: string }) => [m.orgId, m.role]), [[orgA, "employee"]]);
  });

  test("a deactivated member who accepts a new invitation is back in the farm", async () => {
    const temp = await addMember(owner, orgA, "mi-returning@example.com", "Rob Returning", "employee");
    await owner.ok("PATCH", `${a}/members/${temp.userId}`, { active: false });
    assert.equal((await temp.c.call("GET", `${a}/tickets`)).status, 404);
    assert.equal((await temp.c.ok("GET", "/api/me")).memberships.length, 0);

    const inv = await owner.ok("POST", `${a}/invitations`, { role: "employee" });
    assert.deepEqual(await temp.c.ok("POST", `/api/invitations/${inv.token}/accept`, {}), { orgId: orgA });
    assert.equal((await temp.c.call("GET", `${a}/tickets`)).status, 200);
    assert.deepEqual((await temp.c.ok("GET", "/api/me")).memberships.map((m: { orgId: string; role: string }) => [m.orgId, m.role]), [[orgA, "employee"]]);
    const listed = (await members()).filter((m) => m.userId === temp.userId);
    assert.deepEqual(listed.map((m) => [m.role, m.active]), [["employee", true]]);
    assert.equal((await injectClient(app).call("GET", `/api/invitations/${inv.token}`)).body.error, "invite_invalid", "the link is used up");
  });
});
