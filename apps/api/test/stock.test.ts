import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { StockDetailDto, StockDto } from "@sierra/shared";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client;
let admin: Client;
let worker: Client;
let ownerB: Client;
let a: string;
let b: string;

before(async () => {
  await startApp();
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

after(stopApp);

const field = async (name: string, usableAreaHa = 10) => (await owner.ok("POST", `${a}/assets`, { kind: "field", name, type: "arable", details: { usableAreaHa } })).id as string;
const product = async (name: string, unit = "l", kind = "plant_protection") => (await owner.ok("POST", `${a}/products`, { name, kind, unit })).id as string;
const buy = (productId: string, date: string, quantity: number, unit: string, grossAmount: number, counterparty = "Agro-Sklep") =>
  owner.ok("POST", `${a}/purchases`, { date, counterparty, documentNo: "FV 1/2026", lines: [{ productId, quantity, unit, netAmount: grossAmount, vatRate: "0", grossAmount }] });
const treat = async (fieldId: string, productId: string, date: string, quantity: number, status: "done" | "planned" = "done") =>
  (await owner.ok("POST", `${a}/treatments`, { fieldId, season: 2041, kind: "spraying", status, date, areaHa: 1, products: [{ productId, quantity }] })).id as string;
const stockOf = (c: Client, productId: string) => c.ok<StockDetailDto>("GET", `${a}/stock/${productId}`);
const list = (c: Client) => c.ok<StockDto[]>("GET", `${a}/stock`);

describe("stock levels", () => {
  test("purchased − used in done treatments, in the product's unit, planned use apart", async () => {
    const f = await field("Za stodołą");
    const urea = await product("Mocznik", "kg", "fertilizer");
    await buy(urea, day(-30), 1, "t", 250000);
    await treat(f, urea, day(-10), 250);
    await treat(f, urea, day(5), 800, "planned");
    const s = await stockOf(owner, urea);
    assert.equal(s.purchased, 1000, "1 t bought is 1000 kg");
    assert.equal(s.used, 250);
    assert.equal(s.quantity, 750);
    assert.equal(s.planned, 800);
    assert.equal(s.afterPlanned, -50);
    assert.equal(s.shortage, 50);
    assert.deepEqual(s.warnings, ["shortage"]);
    assert.deepEqual(
      s.movements.map((m) => [m.kind, m.quantity, m.unit, m.change, m.balance]),
      [
        ["purchase", 1, "t", 1000, 1000],
        ["use", 250, "kg", -250, 750],
      ],
    );
    assert.equal(s.plannedUses.length, 1);
    assert.equal(s.plannedUses[0]!.fieldName, "Za stodołą");
    assert.deepEqual(s.value, { amount: 187500, unpriced: 0, basis: "gross" }, "750 kg of 1 t bought for 2 500 zł");
    assert.equal(s.lastMovement, day(-10));
  });

  test("quantities add up exactly: 0.1 l + 0.2 l is 0.3 l, not 0.30000000000000004", async () => {
    const f = await field("Dokładne");
    const p = await product("Adiuwant");
    await buy(p, day(-5), 0.1, "l", 1000);
    await buy(p, day(-5), 0.2, "l", 2000);
    await treat(f, p, day(-1), 0.1);
    const s = await stockOf(owner, p);
    assert.equal(s.purchased, 0.3);
    assert.equal(s.quantity, 0.2);
    await buy(p, day(-4), 700, "ml", 7000);
    assert.equal((await stockOf(owner, p)).quantity, 0.9);
  });

  test("first in, first out: what is on hand is valued at the latest purchases' prices", async () => {
    const f = await field("FIFO");
    const p = await product("Fungicyd A");
    await buy(p, day(-60), 10, "l", 100000); // 100 zł/l
    await buy(p, day(-20), 10, "l", 150000); // 150 zł/l
    await treat(f, p, day(-10), 15);
    const s = await stockOf(owner, p);
    assert.equal(s.quantity, 5);
    assert.equal(s.value!.amount, 75000, "the 5 l left are from the second purchase");
    assert.equal(s.layers!.length, 1);
    await buy(p, day(-2), 2, "l", 40000); // 200 zł/l
    const more = await stockOf(owner, p);
    assert.equal(more.value!.amount, 40000 + 75000);
    assert.deepEqual(
      more.layers!.map((l) => [l.source, l.quantity, l.amount]),
      [
        ["purchase", 2, 40000],
        ["purchase", 5, 75000],
      ],
    );
    // Net once the farm says it is a VAT payer.
    await owner.ok("PUT", `${a}/economics/settings`, { costBasis: "net" });
    assert.equal((await stockOf(owner, p)).value!.basis, "net");
    await owner.ok("PUT", `${a}/economics/settings`, { costBasis: "gross" });
  });

  test("a count sets the stock to what was counted; an opening stock starts the day; the correction is the difference", async () => {
    const f = await field("Inwentaryzacja");
    const p = await product("Herbicyd B");
    await buy(p, day(-30), 20, "l", 200000);
    await treat(f, p, day(-20), 5);
    const count = (await owner.ok("POST", `${a}/stock/${p}/entries`, { kind: "count", date: day(-15), quantity: 13, unit: "l", note: "Rozlany kanister" })).id as string;
    let s = await stockOf(owner, p);
    assert.equal(s.quantity, 13);
    assert.equal(s.corrected, -2);
    assert.equal(s.lastCount, day(-15));
    const counted = s.movements.find((m) => m.kind === "count")!;
    assert.equal(counted.change, -2);
    assert.equal(counted.entry!.note, "Rozlany kanister");
    // A use the same day as a count was before it: the count is the end of its day.
    await treat(f, p, day(-15), 3);
    s = await stockOf(owner, p);
    assert.equal(s.quantity, 13);
    assert.equal(s.corrected, 1);
    // A later use comes off the counted stock.
    await treat(f, p, day(-5), 4);
    assert.equal((await stockOf(owner, p)).quantity, 9);
    // An opening stock is the start of its day: the day's purchase adds to it.
    const q = await product("Zaprawa C", "kg", "seed");
    await owner.ok("POST", `${a}/stock/${q}/entries`, { kind: "opening", date: day(-40), quantity: 0.5, unit: "t" });
    await buy(q, day(-40), 100, "kg", 50000);
    const opened = await stockOf(owner, q);
    assert.equal(opened.quantity, 600);
    assert.equal(opened.corrected, 500);
    assert.deepEqual(
      opened.movements.map((m) => m.kind),
      ["opening", "purchase"],
    );
    assert.equal(opened.value!.amount, 300000, "the opening 500 kg is valued at the price of the purchase (500 zł per 100 kg)");
    // Edited and deleted.
    await owner.ok("PUT", `${a}/stock/entries/${count}`, { kind: "count", date: day(-15), quantity: 15, unit: "l", note: null });
    assert.equal((await stockOf(owner, p)).quantity, 11);
    await owner.ok("DELETE", `${a}/stock/entries/${count}`);
    assert.equal((await stockOf(owner, p)).quantity, 8);
    assert.equal((await stockOf(owner, p)).lastCount, null);
  });

  test("an opening stock of a product never bought has no price", async () => {
    const p = await product("Stary zapas");
    await owner.ok("POST", `${a}/stock/${p}/entries`, { kind: "opening", date: day(-100), quantity: 12, unit: "l" });
    const s = await stockOf(owner, p);
    assert.equal(s.quantity, 12);
    assert.deepEqual(s.value, { amount: 0, unpriced: 12, basis: "gross" });
  });

  test("used more than bought is negative and a warning; a minimum makes it low", async () => {
    const f = await field("Ujemne");
    const p = await product("Insektycyd D");
    await buy(p, day(-10), 1, "l", 10000);
    await treat(f, p, day(-3), 1.5);
    let s = await stockOf(owner, p);
    assert.equal(s.quantity, -0.5);
    assert.deepEqual(s.warnings, ["negative"]);
    assert.deepEqual(s.value, { amount: 0, unpriced: 0, basis: "gross" });
    await buy(p, day(-1), 2, "l", 20000);
    await owner.ok("PUT", `${a}/stock/${p}/minimum`, { minQuantity: 2 });
    s = await stockOf(owner, p);
    assert.equal(s.quantity, 1.5);
    assert.equal(s.minQuantity, 2);
    assert.deepEqual(s.warnings, ["low"]);
    await admin.ok("PUT", `${a}/stock/${p}/minimum`, { minQuantity: null });
    assert.deepEqual((await stockOf(owner, p)).warnings, []);
  });

  test("a plan marked done moves from planned to used; a deleted treatment gives its quantity back", async () => {
    const f = await field("Plan");
    const p = await product("Regulator E");
    await buy(p, day(-10), 10, "l", 10000);
    const plan = await treat(f, p, day(2), 4, "planned");
    assert.deepEqual([(await stockOf(owner, p)).quantity, (await stockOf(owner, p)).planned], [10, 4]);
    await owner.ok("POST", `${a}/treatments/complete`, { ids: [plan], date: day() });
    const done = await stockOf(owner, p);
    assert.deepEqual([done.quantity, done.planned, done.shortage], [6, 0, 0]);
    await owner.ok("DELETE", `${a}/treatments/${plan}`);
    assert.equal((await stockOf(owner, p)).quantity, 10);
  });

  test("a deleted field's use still counts and says the field is deleted", async () => {
    const f = await field("Do usunięcia");
    const p = await product("Fungicyd F");
    await buy(p, day(-10), 5, "l", 10000);
    await treat(f, p, day(-2), 2);
    await owner.ok("DELETE", `${a}/assets/${f}`);
    const s = await stockOf(owner, p);
    assert.equal(s.quantity, 3);
    const use = s.movements.find((m) => m.kind === "use")!;
    assert.equal(use.fieldName, "Do usunięcia");
    assert.equal(use.fieldDeleted, true);
  });

  test("archived products: listed while something is on hand; a product with entries is archived, keeps its kind of unit", async () => {
    const p = await product("Archiwalny", "kg", "fertilizer");
    await owner.ok("POST", `${a}/stock/${p}/entries`, { kind: "opening", date: day(-5), quantity: 40, unit: "kg" });
    const locked = await owner.call("PUT", `${a}/products/${p}`, { name: "Archiwalny", kind: "fertilizer", unit: "l" });
    assert.equal(locked.status, 409);
    assert.equal((locked.body as { error: string }).error, "product_unit_locked");
    await owner.ok("PUT", `${a}/products/${p}`, { name: "Archiwalny", kind: "fertilizer", unit: "t" });
    assert.equal((await stockOf(owner, p)).quantity, 0.04, "40 kg is 0.04 t");
    const removed = await owner.ok<{ archived: boolean }>("DELETE", `${a}/products/${p}`);
    assert.equal(removed.archived, true);
    const row = (await list(owner)).find((s) => s.productId === p);
    assert.ok(row?.archived, "an archived product with stock is still listed");
    // Counted to zero, it leaves the list but its page still answers.
    await owner.ok("POST", `${a}/stock/${p}/entries`, { kind: "count", date: day(), quantity: 0, unit: "kg" });
    assert.ok(!(await list(owner)).some((s) => s.productId === p));
    assert.equal((await stockOf(owner, p)).quantity, 0);
    // An unused product without entries is still deleted for real.
    const fresh = await product("Pomyłka");
    assert.equal((await owner.ok<{ archived: boolean }>("DELETE", `${a}/products/${fresh}`)).archived, false);
    assert.equal((await owner.call("GET", `${a}/stock/${fresh}`)).status, 404);
  });

  test("entries are checked: the unit must convert, the quantity must not be negative", async () => {
    const p = await product("Walidacja");
    const bad = await owner.call("POST", `${a}/stock/${p}/entries`, { kind: "count", date: day(), quantity: 1, unit: "kg" });
    assert.equal(bad.status, 400);
    assert.equal((bad.body as { error: string }).error, "unit_mismatch");
    assert.equal((await owner.call("POST", `${a}/stock/${p}/entries`, { kind: "count", date: day(), quantity: -1, unit: "l" })).status, 400);
    assert.equal((await owner.call("POST", `${a}/stock/${p}/entries`, { kind: "loss", date: day(), quantity: 1, unit: "l" })).status, 400);
    assert.equal((await owner.call("POST", `${a}/stock/${p}/entries`, { kind: "count", date: "2026-02-31", quantity: 1, unit: "l" })).status, 400);
    assert.equal((await owner.call("PUT", `${a}/stock/${p}/minimum`, { minQuantity: -2 })).status, 400);
  });
});

describe("who sees and changes stock", () => {
  test("employees see quantities, never values, prices or sellers, and cannot enter counts or minimums", async () => {
    const f = await field("Pracownik");
    const p = await product("Dla pracownika");
    await buy(p, day(-10), 10, "l", 123400, "Tajny Sprzedawca");
    await treat(f, p, day(-1), 1);
    const entry = (await owner.ok("POST", `${a}/stock/${p}/entries`, { kind: "count", date: day(), quantity: 8, unit: "l" })).id as string;
    const s = await stockOf(worker, p);
    assert.equal(s.quantity, 8);
    assert.equal(s.value, null);
    assert.equal(s.layers, null);
    for (const m of s.movements) {
      assert.equal(m.amount, null);
      assert.equal(m.counterparty, null);
      assert.equal(m.documentNo, null);
    }
    const text = JSON.stringify([s, await list(worker)]);
    assert.ok(!text.includes("Tajny") && !text.includes("123400") && !text.includes("FV 1/2026"), "nothing about money in what an employee reads");
    assert.ok((await list(worker)).every((x) => x.value === null));
    assert.equal((await worker.call("POST", `${a}/stock/${p}/entries`, { kind: "count", date: day(), quantity: 1, unit: "l" })).status, 403);
    assert.equal((await worker.call("PUT", `${a}/stock/entries/${entry}`, { kind: "count", date: day(), quantity: 1, unit: "l" })).status, 403);
    assert.equal((await worker.call("DELETE", `${a}/stock/entries/${entry}`)).status, 403);
    assert.equal((await worker.call("PUT", `${a}/stock/${p}/minimum`, { minQuantity: 1 })).status, 403);
    // Admins manage stock and see its value.
    await admin.ok("PUT", `${a}/stock/entries/${entry}`, { kind: "count", date: day(), quantity: 7, unit: "l" });
    assert.equal((await stockOf(admin, p)).value!.amount, 86380, "7 l at 12 340 gr per litre");
  });

  test("another farm sees none of it: 404 for its products and entries, nothing in its list", async () => {
    const p = await product("Tylko A");
    const entry = (await owner.ok("POST", `${a}/stock/${p}/entries`, { kind: "opening", date: day(), quantity: 3, unit: "l" })).id as string;
    assert.equal((await ownerB.call("GET", `${b}/stock/${p}`)).status, 404);
    assert.equal((await ownerB.call("POST", `${b}/stock/${p}/entries`, { kind: "count", date: day(), quantity: 1, unit: "l" })).status, 404);
    assert.equal((await ownerB.call("PUT", `${b}/stock/entries/${entry}`, { kind: "count", date: day(), quantity: 1, unit: "l" })).status, 404);
    assert.equal((await ownerB.call("DELETE", `${b}/stock/entries/${entry}`)).status, 404);
    assert.equal((await ownerB.call("PUT", `${b}/stock/${p}/minimum`, { minQuantity: 1 })).status, 404);
    assert.equal((await ownerB.call("GET", `${a}/stock`)).status, 404, "not a member of farm A");
    assert.deepEqual(await ownerB.ok("GET", `${b}/stock`), []);
    assert.equal((await stockOf(owner, p)).quantity, 3, "nothing changed");
  });
});
