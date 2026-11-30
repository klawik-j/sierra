import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { app, injectClient, signIn, signUp, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let ownerA: Client, adminA: Client, workerA: Client, ownerB: Client;
let orgA: string, orgB: string;
let ids: { owner: string; admin: string; worker: string };

before(async () => {
  await startApp();
  ({ ownerA, adminA, workerA, ownerB, orgA, orgB, ids } = await twoFarms());
});

after(stopApp);

describe("roles", () => {
  test("employees cannot manage assets, contacts, members or settings", async () => {
    const a = `/api/o/${orgA}`;
    assert.equal((await workerA.call("POST", `${a}/assets`, { kind: "machine", name: "x", type: "tractor" })).status, 403);
    assert.equal((await workerA.call("POST", `${a}/contacts`, { name: "x" })).status, 403);
    assert.equal((await workerA.call("POST", `${a}/members`, { email: "n@example.com", name: "n", password: "password1", role: "employee" })).status, 403);
    assert.equal((await workerA.call("POST", `${a}/invitations`, { role: "employee" })).status, 403);
    assert.equal((await workerA.call("POST", `${a}/categories`, { name: "x", color: "#112233" })).status, 403);
    assert.equal((await workerA.call("PATCH", a, { name: "x" })).status, 403);
    assert.equal((await adminA.call("PATCH", a, { name: "x" })).status, 403, "only owners change farm settings");
    assert.equal((await adminA.call("POST", `${a}/assets`, { kind: "building", name: "Barn", type: "barn" })).status, 200);
  });

  test("admins cannot grant or change the owner role; the last owner is protected", async () => {
    const a = `/api/o/${orgA}`;
    assert.equal((await adminA.call("POST", `${a}/members`, { email: "o2@example.com", name: "o2", password: "password1", role: "owner" })).status, 403);
    assert.equal((await adminA.call("PATCH", `${a}/members/${ids.owner}`, { role: "employee" })).status, 403);
    assert.equal((await adminA.call("PATCH", `${a}/members/${ids.worker}`, { role: "owner" })).status, 403);
    assert.equal((await ownerA.call("PATCH", `${a}/members/${ids.owner}`, { role: "admin" })).body.error, "last_owner");
    assert.equal((await ownerA.call("PATCH", `${a}/members/${ids.owner}`, { active: false })).body.error, "last_owner");
  });

  test("a deactivated member loses access immediately", async () => {
    const a = `/api/o/${orgA}`;
    const { userId } = await ownerA.ok("POST", `${a}/members`, { email: "temp@example.com", name: "Temp", password: "password1", role: "employee" });
    const temp = await signIn("temp@example.com");
    assert.equal((await temp.call("GET", `${a}/tickets`)).status, 200);
    await adminA.ok("PATCH", `${a}/members/${userId}`, { active: false });
    assert.equal((await temp.call("GET", `${a}/tickets`)).status, 404);
    assert.equal((await temp.ok("GET", "/api/me")).memberships.length, 0);
  });

  test("managers can set a temporary password, but never for accounts shared with another farm", async () => {
    const a = `/api/o/${orgA}`;
    const { userId } = await ownerA.ok("POST", `${a}/members`, { email: "forgot@example.com", name: "Forgetful", password: "password1", role: "employee" });
    const old = await signIn("forgot@example.com");
    assert.equal((await workerA.call("POST", `${a}/members/${userId}/password`, { password: "newpass123" })).status, 403);
    assert.equal((await adminA.call("POST", `${a}/members/${ids.owner}/password`, { password: "newpass123" })).status, 403, "admin cannot reset an owner");
    assert.equal((await adminA.call("POST", `${a}/members/${userId}/password`, { password: "short" })).status, 400);
    await adminA.ok("POST", `${a}/members/${userId}/password`, { password: "newpass123" });
    assert.equal((await old.call("GET", "/api/me")).status, 401, "existing sessions are signed out");
    assert.equal((await injectClient(app).call("POST", "/api/auth/login", { email: "forgot@example.com", password: "password1" })).status, 401);
    const fresh = injectClient(app);
    await fresh.ok("POST", "/api/auth/login", { email: "forgot@example.com", password: "newpass123" });

    // the same person joins a second farm -> farm A can no longer touch the password
    const other = await signUp("other-owner@example.com", "Other", "Gamma Farm");
    const { token } = await other.c.ok("POST", `/api/o/${other.orgId}/invitations`, { role: "employee" });
    await fresh.ok("POST", `/api/invitations/${token}/accept`, {});
    assert.equal((await adminA.call("POST", `${a}/members/${userId}/password`, { password: "takeover123" })).body.error, "multi_farm_account");
    assert.equal((await other.c.call("POST", `/api/o/${other.orgId}/members/${userId}/password`, { password: "takeover123" })).body.error, "multi_farm_account");
    assert.equal((await ownerB.call("POST", `/api/o/${orgB}/members/${userId}/password`, { password: "takeover123" })).status, 404, "not a member of that farm");
  });
});

describe("invitations", () => {
  test("invite link lets a new person join with the invited role, once", async () => {
    const a = `/api/o/${orgA}`;
    const { token } = await adminA.ok("POST", `${a}/invitations`, { role: "employee" });
    assert.equal((await adminA.call("POST", `${a}/invitations`, { role: "owner" })).status, 403);
    const anon = injectClient(app);
    const info = await anon.ok("GET", `/api/invitations/${token}`);
    assert.equal(info.orgName, "Alpha Farm");
    assert.equal(info.role, "employee");
    assert.equal((await anon.call("POST", `/api/invitations/${token}/accept`, { email: "owner-b@example.com", name: "x", password: "password1" })).body.error, "email_taken");
    await anon.ok("POST", `/api/invitations/${token}/accept`, { email: "new@example.com", name: "New Hand", password: "password1" });
    const me = await anon.ok("GET", "/api/me");
    assert.deepEqual(me.memberships.map((m: { orgId: string; role: string }) => [m.orgId, m.role]), [[orgA, "employee"]]);
    assert.equal((await injectClient(app).call("GET", `/api/invitations/${token}`)).body.error, "invite_invalid");

    // an existing user of another farm can accept while signed in and then belongs to both
    const second = await ownerA.ok("POST", `${a}/invitations`, { role: "admin" });
    await ownerB.ok("POST", `/api/invitations/${second.token}/accept`, {});
    const both = await ownerB.ok("GET", "/api/me");
    assert.deepEqual(both.memberships.map((m: { orgId: string }) => m.orgId).sort(), [orgA, orgB].sort());
    assert.equal((await ownerB.ok("GET", `${a}/bootstrap`)).role, "admin");
    assert.equal((await ownerB.ok("GET", `/api/o/${orgB}/bootstrap`)).role, "owner");
  });
});
