import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { ActivityDto, TicketDetailDto, TreatmentBatchDto, TreatmentDto } from "@sierra/shared";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, admin: Client, worker: Client, stranger: Client;
let a: string, b: string;
let ids: { owner: string; admin: string; worker: string };

before(async () => {
  await startApp();
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB: stranger } = farms);
  ({ ids } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

after(stopApp);

const field = async (name: string, base = a, c = owner) => (await c.ok("POST", `${base}/assets`, { kind: "field", name, type: "arable" })).id as string;
const product = async (name: string, kind = "plant_protection", unit = "l", base = a, c = owner) => (await c.ok("POST", `${base}/products`, { name, kind, unit })).id as string;
const crop = async (fieldId: string, season: number, code = "winter_wheat") => (await owner.ok("POST", `${a}/crops`, { fieldId, season, crop: code })).id as string;
const treatments = (query = "", c = owner) => c.ok<TreatmentDto[]>("GET", `${a}/treatments${query}`);
const batch = (body: object, c = owner) => c.ok<TreatmentBatchDto>("POST", `${a}/treatments/batch`, body);
const target = (fieldId: string, areaHa: number, over: object = {}) => ({ fieldId, season: 2027, areaHa, ...over });
const amounts = (t: TreatmentDto) => t.products.map((p) => [p.dose, p.quantity]);
const activityOf = (assetId: string) => owner.ok<ActivityDto[]>("GET", `${a}/activity?assetId=${assetId}`);

describe("one treatment on several fields", () => {
  test("one form makes a record per field, grouped, each with its own crop, area and totals", async () => {
    const [north, south, east] = [await field("Północ"), await field("Południe"), await field("Wschód")];
    const wheat = await crop(north, 2027);
    const herbicide = await product("Komplet 560 SC");
    const adjuvant = await product("Atpolan 80 EC", "other", "ml");
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Opryskiwacz", type: "sprayer" })).id as string;
    const ticket = (await owner.ok("POST", `${a}/tickets`, { title: "Oprysk", assetIds: [north, south, east] })).id as string;
    const result = await batch({
      kind: "spraying",
      date: day(),
      ticketId: ticket,
      machineIds: [machine],
      reason: "Chwasty dwuliścienne",
      bbch: 13,
      waterLPerHa: 200,
      products: [{ productId: herbicide, dose: 0.5 }],
      fields: [target(north, 10, { cropId: wheat, season: 2026 }), target(south, 2.5), target(east, 4, { products: [{ productId: adjuvant, quantity: 333 }] })],
    });
    assert.ok(result.groupId);
    assert.equal(result.ids.length, 3);
    const group = await treatments(`?groupId=${result.groupId}`);
    assert.equal(group.length, 3);
    const of = (id: string) => group.find((x) => x.fieldId === id)!;
    assert.deepEqual([of(north).cropId, of(north).season], [wheat, 2027], "the crop's season wins");
    assert.deepEqual([of(south).cropId, of(south).season], [null, 2027]);
    assert.deepEqual(amounts(of(north)), [[0.5, 5]]);
    assert.deepEqual(amounts(of(south)), [[0.5, 1.25]]);
    assert.deepEqual(amounts(of(east)), [[83.25, 333]], "a field with amounts of its own keeps them");
    for (const x of group) {
      assert.equal(x.status, "done");
      assert.equal(x.groupId, result.groupId);
      assert.equal(x.performedBy, ids.owner);
      assert.deepEqual(x.machineIds, [machine]);
      assert.equal(x.ticketId, ticket);
      assert.equal(x.reason, "Chwasty dwuliścienne");
    }
    assert.equal((await activityOf(south)).filter((x) => x.action === "treatmentAdded").length, 1);
    const detail = await owner.ok<TicketDetailDto>("GET", `${a}/tickets/${ticket}`);
    assert.equal(detail.activity.filter((x) => x.action === "treatmentAdded").length, 1, "the ticket gets one entry for the whole batch");
  });

  test("a total without a dose is spread over the fields by area; one field makes no group", async () => {
    const [one, two] = [await field("Duże"), await field("Małe")];
    const fert = await product("Saletra", "fertilizer", "kg");
    const result = await batch({ kind: "fertilizing", date: day(), products: [{ productId: fert, quantity: 300 }], fields: [target(one, 10), target(two, 5)] });
    const group = await treatments(`?groupId=${result.groupId}`);
    assert.deepEqual(group.map(amounts).sort(), [[[20, 100]], [[20, 200]]]);
    const single = await batch({ kind: "tillage", date: day(), fields: [target(one, 10)] });
    assert.equal(single.groupId, null);
    assert.equal((await treatments(`?fieldId=${one}`)).find((x) => x.id === single.ids[0])!.groupId, null);
  });

  test("every field, crop, machine, product and ticket must be the farm's own", async () => {
    const mine = await field("Moje");
    const theirs = await field("Obce", b, stranger);
    const theirCrop = (await stranger.ok("POST", `${b}/crops`, { fieldId: theirs, season: 2027, crop: "oats" })).id as string;
    const otherField = await field("Inne moje");
    const otherCrop = await crop(otherField, 2027);
    const theirProduct = await product("Obcy środek", "plant_protection", "l", b, stranger);
    const theirTicket = (await stranger.ok("POST", `${b}/tickets`, { title: "Obce" })).id as string;
    const theirMachine = (await stranger.ok("POST", `${b}/assets`, { kind: "machine", name: "Obcy", type: "tractor" })).id as string;
    const base = { kind: "spraying", date: day() };
    const tried = async (body: object) => (await owner.call("POST", `${a}/treatments/batch`, { ...base, ...body })).status;
    assert.equal(await tried({ fields: [target(mine, 1), target(theirs, 1)] }), 404);
    assert.equal(await tried({ fields: [target(mine, 1, { cropId: theirCrop })] }), 400);
    assert.equal(await tried({ fields: [target(mine, 1, { cropId: otherCrop })] }), 400, "a crop of another field");
    assert.equal(await tried({ fields: [target(mine, 1)], products: [{ productId: theirProduct, dose: 1 }] }), 400);
    assert.equal(await tried({ fields: [target(mine, 1, { products: [{ productId: theirProduct, dose: 1 }] })] }), 400);
    assert.equal(await tried({ fields: [target(mine, 1)], ticketId: theirTicket }), 404);
    assert.equal(await tried({ fields: [target(mine, 1)], machineIds: [theirMachine] }), 400);
    assert.equal(await tried({ fields: [target(mine, 1), target(mine, 2)] }), 400, "a field twice");
    assert.equal(await tried({ fields: [target(mine, 1, { id: "x" })] }), 400, "record ids only when editing a group");
    assert.equal((await treatments(`?fieldId=${mine}`)).length, 0, "nothing of a refused batch is saved");
    assert.equal((await stranger.call("POST", `${b}/treatments/batch`, { ...base, fields: [target(mine, 1)] })).status, 404);
  });
});

describe("planned treatments", () => {
  test("managers plan, ahead and with nobody to do it yet; employees only record work done", async () => {
    const f = await field("Plan");
    const plan = { fieldId: f, season: 2027, kind: "spraying", status: "planned", date: day(30), areaHa: 3 };
    assert.equal((await worker.call("POST", `${a}/treatments`, plan)).status, 403);
    assert.equal((await worker.call("POST", `${a}/treatments/batch`, { kind: "spraying", status: "planned", date: day(30), fields: [target(f, 3)] })).status, 403);
    const id = (await admin.ok("POST", `${a}/treatments`, plan)).id as string;
    const planned = (await treatments(`?fieldId=${f}`)).find((x) => x.id === id)!;
    assert.deepEqual([planned.status, planned.performedBy], ["planned", null]);
    assert.ok((await activityOf(f)).some((x) => x.action === "treatmentPlanned"));
    const done = (await worker.ok("POST", `${a}/treatments`, { ...plan, status: "done", date: day() })).id as string;
    assert.deepEqual(
      (await treatments(`?fieldId=${f}&status=planned`)).map((x) => x.id),
      [id],
    );
    assert.deepEqual(
      (await treatments(`?fieldId=${f}&status=done`)).map((x) => x.id),
      [done],
    );
    assert.equal((await owner.call("GET", `${a}/treatments?status=soon`)).status, 400);
    // An employee's own record stays done: turning it into a plan is planning.
    assert.equal((await worker.call("PUT", `${a}/treatments/${done}`, { ...plan, status: "planned" })).status, 403);
    // Everyone sees the plan.
    assert.ok((await treatments(`?status=planned`, worker)).some((x) => x.id === id));
  });

  test("anyone who records work marks a plan done: the day, who, the areas and the doses", async () => {
    const [one, two] = [await field("Pole 1"), await field("Pole 2")];
    const herb = await product("Herbicyd");
    const fung = await product("Fungicyd");
    const ticket = (await owner.ok("POST", `${a}/tickets`, { title: "Oprysk", assetIds: [one, two], assigneeIds: [ids.worker] })).id as string;
    const plan = await batch({ kind: "spraying", status: "planned", date: day(7), ticketId: ticket, reason: "Miotła", products: [{ productId: herb, dose: 1 }], fields: [target(one, 4), target(two, 6)] });
    const [first, second] = plan.ids as [string, string];

    // The worker did it, a day early, on less of the first field.
    await worker.ok("POST", `${a}/treatments/complete`, { ids: plan.ids, date: day(), startTime: "06:30", bbch: 31, areas: [{ id: first, areaHa: 3 }] });
    const group = await treatments(`?groupId=${plan.groupId}`);
    const of = (id: string) => group.find((x) => x.id === id)!;
    for (const x of group) {
      assert.deepEqual([x.status, x.date, x.performedBy, x.startTime, x.bbch, x.reason], ["done", day(), ids.worker, "06:30", 31, "Miotła"], "what was left out keeps the plan's value");
    }
    assert.deepEqual([of(first).areaHa, amounts(of(first))], [3, [[1, 3]]], "a new area: totals follow the dose");
    assert.deepEqual(amounts(of(second)), [[1, 6]]);
    assert.ok((await activityOf(one)).some((x) => x.action === "treatmentDone"));
    const detail = await owner.ok<TicketDetailDto>("GET", `${a}/tickets/${ticket}`);
    assert.equal(detail.activity.filter((x) => x.action === "treatmentDone").length, 1);

    // Done is done.
    const again = await worker.call("POST", `${a}/treatments/complete`, { ids: [first], date: day() });
    assert.deepEqual([again.status, again.body.error], [409, "treatment_done"]);

    // Doses changed when marking done replace the plan's products, a total spread by area.
    const other = await batch({ kind: "spraying", status: "planned", date: day(3), products: [{ productId: herb, dose: 1 }], fields: [target(one, 4), target(two, 6)] });
    await owner.ok("POST", `${a}/treatments/complete`, { ids: other.ids, date: day(), performedBy: ids.admin, products: [{ productId: fung, quantity: 5 }] });
    const changed = await treatments(`?groupId=${other.groupId}`);
    assert.deepEqual(changed.map((x) => [x.performedBy, x.products.map((p) => [p.productName, p.dose, p.quantity])]).sort(), [
      [ids.admin, [["Fungicyd", 0.5, 2]]],
      [ids.admin, [["Fungicyd", 0.5, 3]]],
    ]);
  });

  test("marking done checks every treatment and person belongs to the farm", async () => {
    const f = await field("Sprawdzane");
    const mine = (await owner.ok("POST", `${a}/treatments`, { fieldId: f, season: 2027, kind: "tillage", status: "planned", date: day(5), areaHa: 2 })).id as string;
    const theirField = await field("Ich", b, stranger);
    const theirs = (await stranger.ok("POST", `${b}/treatments`, { fieldId: theirField, season: 2027, kind: "tillage", status: "planned", date: day(5), areaHa: 2 })).id as string;
    const theirProduct = await product("Ich środek", "plant_protection", "l", b, stranger);
    const call = (body: object, c = owner) => c.call("POST", `${a}/treatments/complete`, { date: day(), ...body });
    assert.equal((await call({ ids: [mine, theirs] })).status, 404);
    assert.equal((await stranger.call("POST", `${b}/treatments/complete`, { ids: [mine], date: day() })).status, 404);
    assert.equal((await call({ ids: [mine], areas: [{ id: theirs, areaHa: 1 }] })).status, 404);
    assert.equal((await call({ ids: [mine], performedBy: "nobody" })).status, 400);
    assert.equal((await call({ ids: [mine], products: [{ productId: theirProduct, dose: 1 }] })).status, 400);
    assert.equal((await treatments(`?fieldId=${f}`))[0]!.status, "planned", "nothing changed");
  });

  test("a plan becomes a ticket for a worker, linked back, with its fields", async () => {
    const [one, two] = [await field("Zlecone 1"), await field("Zlecone 2")];
    const plan = await batch({ kind: "fertilizing", status: "planned", date: day(10), fields: [target(one, 4), target(two, 6)] });
    const body = { treatmentIds: plan.ids, ticket: { title: "Nawożenie – 2 pola", description: "Saletra 150 kg/ha", checklist: ["Zlecone 1 – 4 ha", "Zlecone 2 – 6 ha"], assigneeIds: [ids.worker], dueDate: day(10) } };
    assert.equal((await worker.call("POST", `${a}/treatments/ticket`, body)).status, 403);
    const ticket = await admin.ok<{ id: string; key: string }>("POST", `${a}/treatments/ticket`, body);
    const detail = await worker.ok<TicketDetailDto>("GET", `${a}/tickets/${ticket.id}`);
    assert.deepEqual([...detail.assetIds].sort(), [one, two].sort(), "the fields are on the ticket");
    assert.deepEqual(detail.assigneeIds, [ids.worker]);
    assert.deepEqual(
      detail.checklist.map((c) => c.text),
      ["Zlecone 1 – 4 ha", "Zlecone 2 – 6 ha"],
    );
    assert.ok((await treatments(`?groupId=${plan.groupId}`)).every((x) => x.ticketId === ticket.id));
    assert.equal((await treatments(`?ticketId=${ticket.id}`, worker)).length, 2);

    const twice = await admin.call("POST", `${a}/treatments/ticket`, body);
    assert.deepEqual([twice.status, twice.body.error], [409, "treatment_has_ticket"]);
    // Once the ticket is deleted the plan can be handed out again.
    await owner.ok("DELETE", `${a}/tickets/${ticket.id}`);
    await admin.ok("POST", `${a}/treatments/ticket`, body);

    const done = (await owner.ok("POST", `${a}/treatments`, { fieldId: one, season: 2027, kind: "tillage", date: day(), areaHa: 4 })).id as string;
    assert.equal((await owner.call("POST", `${a}/treatments/ticket`, { ...body, treatmentIds: [done] })).status, 409);
  });

  test("handing a plan out checks the treatments and the ticket's people belong to the farm", async () => {
    const f = await field("Zlecenie");
    const plan = (await owner.ok("POST", `${a}/treatments`, { fieldId: f, season: 2027, kind: "tillage", status: "planned", date: day(5), areaHa: 2 })).id as string;
    const theirField = await field("Ich zlecenie", b, stranger);
    const theirs = (await stranger.ok("POST", `${b}/treatments`, { fieldId: theirField, season: 2027, kind: "tillage", status: "planned", date: day(5), areaHa: 2 })).id as string;
    const ticket = { title: "Orka" };
    assert.equal((await owner.call("POST", `${a}/treatments/ticket`, { treatmentIds: [plan, theirs], ticket })).status, 404);
    assert.equal((await stranger.call("POST", `${b}/treatments/ticket`, { treatmentIds: [plan], ticket })).status, 404);
    const strangerId = (await stranger.ok<{ user: { id: string } }>("GET", "/api/me")).user.id;
    assert.equal((await owner.call("POST", `${a}/treatments/ticket`, { treatmentIds: [plan], ticket: { ...ticket, assigneeIds: [strangerId] } })).status, 400);
    assert.equal((await treatments(`?fieldId=${f}`))[0]!.ticketId, null, "nothing was linked");
  });
});

describe("a group edited and deleted together", () => {
  test("shared values change on every field, fields are added and removed, untouched amounts stay exact", async () => {
    const [one, two, three] = [await field("Grupa 1"), await field("Grupa 2"), await field("Grupa 3")];
    const herb = await product("Grupowy");
    const made = await batch({ kind: "spraying", status: "planned", date: day(4), products: [{ productId: herb, quantity: 10 }], fields: [target(one, 3), target(two, 4)] }, admin);
    const [first, second] = made.ids as [string, string];
    const before = await treatments(`?groupId=${made.groupId}`);
    const kept = before.find((x) => x.id === first)!;
    await owner.ok("PUT", `${a}/treatments/group/${made.groupId}`, {
      kind: "spraying",
      status: "planned",
      date: day(6),
      notes: "Po deszczu",
      products: [{ productId: herb, dose: 2 }],
      fields: [{ id: first, fieldId: one, season: 2027, areaHa: 3, products: kept.products.map((p) => ({ productId: p.productId, dose: p.dose, quantity: p.quantity })) }, target(three, 5)],
    });
    const after = await treatments(`?groupId=${made.groupId}`);
    assert.deepEqual(after.map((x) => x.fieldId).sort(), [one, three].sort());
    assert.ok(!after.some((x) => x.id === second), "a field left out is removed");
    const of = (id: string) => after.find((x) => x.fieldId === id)!;
    assert.deepEqual(amounts(of(one)), amounts(kept), "untouched amounts are kept exactly");
    assert.deepEqual(amounts(of(three)), [[2, 10]]);
    assert.ok(after.every((x) => x.date === day(6) && x.notes === "Po deszczu"));
    assert.ok((await activityOf(two)).some((x) => x.action === "treatmentRemoved"));
  });

  test("only whoever may change every record edits or deletes the group; other farms see none of it", async () => {
    const [one, two] = [await field("Cudza 1"), await field("Cudza 2")];
    const made = await batch({ kind: "tillage", date: day(), fields: [target(one, 1), target(two, 1)] });
    const body = { kind: "tillage", date: day(), fields: [target(one, 1)] };
    assert.equal((await worker.call("PUT", `${a}/treatments/group/${made.groupId}`, body)).status, 403);
    assert.equal((await worker.call("DELETE", `${a}/treatments/group/${made.groupId}`)).status, 403);
    assert.equal((await stranger.call("PUT", `${b}/treatments/group/${made.groupId}`, body)).status, 404);
    assert.equal((await stranger.call("DELETE", `${b}/treatments/group/${made.groupId}`)).status, 404);
    const theirField = await field("Ich grupa", b, stranger);
    const theirs = (await stranger.ok("POST", `${b}/treatments`, { fieldId: theirField, season: 2027, kind: "tillage", date: day(), areaHa: 1 })).id as string;
    assert.equal((await owner.call("PUT", `${a}/treatments/group/${made.groupId}`, { ...body, fields: [{ ...target(theirField, 1), id: theirs }] })).status, 404);
    assert.equal((await owner.call("PUT", `${a}/treatments/group/${made.groupId}`, { ...body, fields: [{ ...target(one, 1), id: theirs }] })).status, 404);

    // The worker's own group is theirs to change.
    const own = await batch({ kind: "tillage", date: day(), fields: [target(one, 1), target(two, 1)] }, worker);
    await worker.ok("PUT", `${a}/treatments/group/${own.groupId}`, { ...body, fields: own.ids.map((id, i) => ({ id, ...target([one, two][i]!, 2) })) });
    assert.ok((await treatments(`?groupId=${own.groupId}`)).every((x) => x.areaHa === 2));
    await worker.ok("DELETE", `${a}/treatments/group/${own.groupId}`);
    assert.equal((await treatments(`?groupId=${own.groupId}`)).length, 0);

    await owner.ok("DELETE", `${a}/treatments/group/${made.groupId}`);
    assert.equal((await treatments(`?groupId=${made.groupId}`)).length, 0);
    assert.equal((await owner.call("DELETE", `${a}/treatments/group/${made.groupId}`)).status, 404);
  });

  test("one record of a group is changed or deleted on its own, and stays in the group", async () => {
    const [one, two] = [await field("Osobno 1"), await field("Osobno 2")];
    const made = await batch({ kind: "tillage", status: "planned", date: day(2), fields: [target(one, 1), target(two, 1)] });
    const [first, second] = made.ids as [string, string];
    await owner.ok("PUT", `${a}/treatments/${first}`, { fieldId: one, season: 2027, kind: "tillage", status: "done", date: day(), areaHa: 1.5 });
    const group = await treatments(`?groupId=${made.groupId}`);
    assert.deepEqual(group.find((x) => x.id === first)!.status, "done");
    assert.deepEqual(group.find((x) => x.id === second)!.status, "planned");
    assert.ok((await activityOf(one)).some((x) => x.action === "treatmentDone"));
    await owner.ok("DELETE", `${a}/treatments/${second}`);
    assert.deepEqual(
      (await treatments(`?groupId=${made.groupId}`)).map((x) => x.id),
      [first],
    );
  });
});
