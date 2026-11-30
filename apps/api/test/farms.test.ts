import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { app, injectClient, signUp, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

/** Farm A: owner, admin, employee. Farm B: a different owner. */
let ownerA: Client, workerA: Client;
let orgA: string;

before(async () => {
  await startApp();
  ({ ownerA, workerA, orgA } = await twoFarms());
});

after(stopApp);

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
    assert.equal((await ownerA.call("GET", `/api/o/${second}/bootstrap`)).status, 404, "other people do not get in");

    const numeric = await c.ok("POST", "/api/orgs", { name: "12" });
    assert.equal((await c.ok("GET", `/api/o/${numeric.id}/bootstrap`)).org.ticketPrefix, "SRA", "a name without letters falls back to SRA");
  });

  test("a farm needs a name and its creator a session", async () => {
    const before = (await ownerA.ok("GET", "/api/me")).memberships.length;
    for (const body of [{ name: "" }, { name: "   " }, {}, { name: "x".repeat(121) }]) {
      const res = await ownerA.call("POST", "/api/orgs", body);
      assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", ["name"]]);
    }
    const anon = await injectClient(app).call("POST", "/api/orgs", { name: "Ghost Farm" });
    assert.deepEqual([anon.status, anon.body.error], [401, "unauthorized"]);
    assert.equal((await ownerA.ok("GET", "/api/me")).memberships.length, before);
  });
});

describe("farm settings", () => {
  test("farm settings can stop employees from reporting tickets", async () => {
    const a = `/api/o/${orgA}`;
    await ownerA.ok("PATCH", a, { settings: { employeesSeeAllTickets: true, employeesCreateTickets: false } });
    assert.equal((await workerA.call("POST", `${a}/tickets`, { title: "x" })).status, 403);
    await ownerA.ok("PATCH", a, { settings: { employeesSeeAllTickets: true, employeesCreateTickets: true } });
    assert.equal((await workerA.call("POST", `${a}/tickets`, { title: "x" })).status, 200);
  });
});
