import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { addMember, signUp, startApp, stopApp, type Client } from "./helpers.js";

/** Farm A: owner, admin and two employees (`worker`, `helper`). Farm B: a different owner. */
let owner: Client, admin: Client, worker: Client, helper: Client, ownerB: Client;
let a: string, b: string;

before(async () => {
  await startApp();
  const farm = await signUp("cn-owner@example.com", "Olga Owner", "Contact Farm");
  owner = farm.c;
  a = `/api/o/${farm.orgId}`;
  admin = (await addMember(owner, farm.orgId, "cn-admin@example.com", "Adam Admin", "admin")).c;
  worker = (await addMember(owner, farm.orgId, "cn-worker@example.com", "Wanda Worker", "employee")).c;
  helper = (await addMember(owner, farm.orgId, "cn-helper@example.com", "Henry Helper", "employee")).c;
  const other = await signUp("cn-owner-b@example.com", "Bob Other", "Beta Farm");
  ownerB = other.c;
  b = `/api/o/${other.orgId}`;
});

after(stopApp);

type Contact = { id: string; name: string; company: string | null; category: string; phone: string | null; phone2: string | null; email: string | null; address: string | null; website: string | null; notes: string | null; assets: object[] };
const contacts = (c: Client = owner): Promise<Contact[]> => c.ok("GET", `${a}/contacts`);
const contact = async (id: string, c: Client = owner) => (await contacts(c)).find((x) => x.id === id);
const fields = (c: Contact | undefined) => c && { name: c.name, company: c.company, category: c.category, phone: c.phone, phone2: c.phone2, email: c.email, address: c.address, website: c.website, notes: c.notes };

describe("contacts", () => {
  test("a contact is updated field by field; what is not sent stays", async () => {
    const full = { name: "Tomasz Mechanic", company: "Agro Service", category: "mechanic", phone: "600 100 200", phone2: "61 555 01 02", email: "Tomasz@Agro-Service.example", address: "Polna 4", website: "https://agro-service.example", notes: "Call before 8" };
    const { id } = await owner.ok("POST", `${a}/contacts`, full);
    const stored = { ...full, email: "tomasz@agro-service.example" };
    assert.deepEqual(fields(await contact(id)), stored);

    assert.deepEqual(await admin.ok("PATCH", `${a}/contacts/${id}`, { phone: " 600 999 888 ", category: "dealer" }), { ok: true });
    assert.deepEqual(fields(await contact(id, worker)), { ...stored, phone: "600 999 888", category: "dealer" });
    await owner.ok("PATCH", `${a}/contacts/${id}`, { name: "Tomasz Dealer", email: "", website: null, phone2: "  " });
    await owner.ok("PATCH", `${a}/contacts/${id}`, {});
    const expected = { ...stored, name: "Tomasz Dealer", phone: "600 999 888", category: "dealer", email: null, website: null, phone2: null };
    assert.deepEqual(fields(await contact(id)), expected);

    for (const [body, path] of [[{ name: "" }, "name"], [{ category: "friend" }, "category"], [{ email: "not-an-email" }, "email"], [{ phone: "1".repeat(41) }, "phone"], [{ notes: "x".repeat(5001) }, "notes"]] as [object, string][]) {
      const res = await owner.call("PATCH", `${a}/contacts/${id}`, { company: "Changed anyway", ...body });
      assert.deepEqual([res.status, res.body.error, res.body.issues.map((i: { path: string }) => i.path)], [400, "validation", [path]], path);
    }
    const byEmployee = await worker.call("PATCH", `${a}/contacts/${id}`, { name: "Mine" });
    assert.deepEqual([byEmployee.status, byEmployee.body.error], [403, "forbidden"]);
    for (const [c, url] of [[owner, `${a}/contacts/no-such-contact`], [ownerB, `${b}/contacts/${id}`]] as [Client, string][]) {
      const res = await c.call("PATCH", url, { name: "Ghost" });
      assert.deepEqual([res.status, res.body.error], [404, "not_found"], url);
    }
    assert.deepEqual(fields(await contact(id)), expected);
  });

  test("a new contact only needs a name and the list is sorted by name", async () => {
    const { id } = await admin.ok("POST", `${a}/contacts`, { name: "  Zenon Supplier " });
    await admin.ok("POST", `${a}/contacts`, { name: "Alicja Vet", category: "vet" });
    assert.deepEqual(fields(await contact(id)), { name: "Zenon Supplier", company: null, category: "other", phone: null, phone2: null, email: null, address: null, website: null, notes: null });
    assert.deepEqual((await contact(id))?.assets, []);
    const names = (await contacts(helper)).map((c) => c.name);
    assert.ok(names.indexOf("Alicja Vet") >= 0 && names.indexOf("Alicja Vet") < names.indexOf("Zenon Supplier"));
    assert.deepEqual(await ownerB.ok("GET", `${b}/contacts`), [], "another farm has its own, empty list");
    const nameless = await owner.call("POST", `${a}/contacts`, { company: "No name Ltd" });
    assert.deepEqual([nameless.status, nameless.body.error, nameless.body.issues[0].path], [400, "validation", "name"]);
  });

  test("a deleted contact disappears from the list, from machines and tickets, and cannot be used anymore", async () => {
    const id = (await owner.ok("POST", `${a}/contacts`, { name: "Retired electrician" })).id;
    const kept = (await owner.ok("POST", `${a}/contacts`, { name: "Current electrician" })).id;
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "building", name: "Cowshed", type: "cowshed" })).id;
    await owner.ok("PUT", `${a}/assets/${machine}/contacts/${id}`, { role: "Electrician" });
    await owner.ok("PUT", `${a}/assets/${machine}/contacts/${kept}`, { role: "Stand-in" });
    const ticket = (await owner.ok("POST", `${a}/tickets`, { title: "Rewire the cowshed", contactIds: [id, kept] })).id;
    const linked = async () => ({
      list: (await contacts()).map((c) => c.id).filter((c) => [id, kept].includes(c)).sort(),
      asset: (await owner.ok("GET", `${a}/assets/${machine}`)).contacts.map((c: { contactId: string }) => c.contactId).sort(),
      ticket: [...(await owner.ok("GET", `${a}/tickets/${ticket}`)).contactIds].sort(),
      tickets: [...(await owner.ok("GET", `${a}/tickets`)).find((t: { id: string }) => t.id === ticket).contactIds].sort(),
    });
    const both = [id, kept].sort();
    assert.deepEqual(await linked(), { list: both, asset: both, ticket: both, tickets: both });

    const byEmployee = await worker.call("DELETE", `${a}/contacts/${id}`);
    assert.deepEqual([byEmployee.status, byEmployee.body.error], [403, "forbidden"]);
    await ownerB.ok("DELETE", `${b}/contacts/${id}`);
    assert.deepEqual(await linked(), { list: both, asset: both, ticket: both, tickets: both }, "neither an employee nor another farm can delete it");

    assert.deepEqual(await admin.ok("DELETE", `${a}/contacts/${id}`), { ok: true });
    assert.deepEqual(await linked(), { list: [kept], asset: [kept], ticket: [kept], tickets: [kept] });

    const patch = await owner.call("PATCH", `${a}/contacts/${id}`, { name: "Back again" });
    assert.deepEqual([patch.status, patch.body.error], [404, "not_found"]);
    const link = await owner.call("PUT", `${a}/assets/${machine}/contacts/${id}`, { role: "Electrician" });
    assert.deepEqual([link.status, link.body.error], [404, "not_found"]);
    for (const res of [await owner.call("POST", `${a}/tickets`, { title: "Call the electrician", contactIds: [id] }), await owner.call("PATCH", `${a}/tickets/${ticket}`, { contactIds: [id, kept] }), await owner.call("POST", `${a}/notes`, { body: "Ask the electrician", contactId: id })]) {
      assert.deepEqual([res.status, res.body.error], [400, "invalid_reference"]);
    }
    assert.deepEqual(await linked(), { list: [kept], asset: [kept], ticket: [kept], tickets: [kept] });
  });
});
