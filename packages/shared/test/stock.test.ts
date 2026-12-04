import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { convertQuantity, exactQuantity, fromExact, stockDetail, stockEntryInput, stockListed, stockMinimumInput, stockSummary, type StockEntryDto, type StockInput, type StockPurchaseIn, type StockUseIn } from "../src/index";

const buy = (over: Partial<StockPurchaseIn>): StockPurchaseIn => ({ id: "line", purchaseId: "doc", date: "2026-03-01", createdAt: "2026-03-01T10:00:00Z", counterparty: "Agro", documentNo: "FV 7", quantity: 10, unit: "l", netAmount: 100000, grossAmount: 108000, ...over });
const use = (over: Partial<StockUseIn>): StockUseIn => ({ treatmentId: "t", groupId: null, kind: "spraying", date: "2026-04-01", createdAt: "2026-04-01T10:00:00Z", fieldId: "f", fieldName: "Pole", fieldDeleted: false, quantity: 1, ...over });
const entry = (over: Partial<StockEntryDto>): StockEntryDto => ({ id: "e", productId: "p", kind: "count", date: "2026-04-01", quantity: 0, unit: "l", note: null, createdBy: null, createdAt: "2026-04-01T10:00:00Z", ...over });

const input = (over: Partial<StockInput> = {}, product: Partial<StockInput["product"]> = {}): StockInput => ({
  product: { id: "p", name: "Środek", kind: "plant_protection", unit: "l", archived: false, minQuantity: null, register: null, ...product },
  purchases: [],
  uses: [],
  planned: [],
  entries: [],
  basis: "gross",
  today: "2026-06-01",
  ...over,
});

describe("exact quantities", () => {
  test("decimal quantities add without float drift", () => {
    assert.equal(0.1 + 0.2 === 0.3, false, "plain floats drift");
    assert.equal(fromExact(exactQuantity(0.1, "l") + exactQuantity(0.2, "l"), "l"), 0.3);
    assert.equal(fromExact(exactQuantity(1.1, "l") * 3n, "l"), 3.3);
  });

  test("units of one kind convert exactly", () => {
    assert.equal(convertQuantity(1.2, "t", "kg"), 1200);
    assert.equal(convertQuantity(250, "ml", "l"), 0.25);
    assert.equal(convertQuantity(0.001, "kg", "g"), 1);
    assert.equal(convertQuantity(1, "g", "t"), 0.000001);
  });

  test("a sum of many small uses stays exact", () => {
    const s = stockDetail(input({ purchases: [buy({ quantity: 1 })], uses: Array.from({ length: 10 }, (_, i) => use({ treatmentId: `t${i}`, quantity: 0.1 })) }));
    assert.equal(s.quantity, 0);
    assert.equal(s.used, 1);
  });
});

describe("stock of a product", () => {
  test("purchased − used + corrections; planned apart with the shortage", () => {
    const s = stockDetail(
      input({
        purchases: [buy({ id: "a", quantity: 20 })],
        uses: [use({ quantity: 6 })],
        planned: [use({ treatmentId: "plan-2", date: "2026-06-20", quantity: 10, fieldName: "B" }), use({ treatmentId: "plan-1", date: "2026-06-10", quantity: 8, fieldName: "A" })],
        entries: [entry({ date: "2026-05-01", quantity: 13 })],
      }),
    );
    assert.deepEqual([s.purchased, s.used, s.corrected, s.quantity], [20, 6, -1, 13]);
    assert.deepEqual([s.planned, s.afterPlanned, s.shortage], [18, -5, 5]);
    assert.deepEqual(
      s.plannedUses.map((p) => p.treatmentId),
      ["plan-1", "plan-2"],
      "soonest first",
    );
    assert.deepEqual(s.warnings, ["shortage"]);
    assert.equal(s.lastCount, "2026-05-01");
    assert.equal(s.lastMovement, "2026-05-01");
  });

  test("one day's order: opening stock, purchases, work, then the count", () => {
    const d = "2026-04-01";
    const s = stockDetail(
      input({
        purchases: [buy({ date: d, quantity: 5 })],
        uses: [use({ date: d, quantity: 2 })],
        entries: [entry({ id: "count", kind: "count", date: d, quantity: 10, createdAt: "2026-01-01T00:00:00Z" }), entry({ id: "open", kind: "opening", date: d, quantity: 4, createdAt: "2026-12-01T00:00:00Z" })],
      }),
    );
    assert.deepEqual(
      s.movements.map((m) => [m.kind, m.change, m.balance]),
      [
        ["opening", 4, 4],
        ["purchase", 5, 9],
        ["use", -2, 7],
        ["count", 3, 10],
      ],
    );
  });

  test("used more than bought is negative; a count brings it back", () => {
    const neg = stockDetail(input({ purchases: [buy({ quantity: 1 })], uses: [use({ quantity: 3 })] }));
    assert.equal(neg.quantity, -2);
    assert.deepEqual(neg.warnings, ["negative"]);
    assert.equal(neg.value!.amount, 0);
    assert.equal(neg.shortage, 0);
    const fixed = stockDetail(input({ purchases: [buy({ quantity: 1 })], uses: [use({ quantity: 3 })], entries: [entry({ date: "2026-05-01", quantity: 4 })] }));
    assert.equal(fixed.quantity, 4);
    assert.equal(fixed.corrected, 6);
  });

  test("planned work with nothing on hand needs all of it", () => {
    const s = stockDetail(input({ purchases: [buy({ quantity: 1 })], uses: [use({ quantity: 3 })], planned: [use({ quantity: 2 })] }));
    assert.deepEqual([s.quantity, s.shortage, s.afterPlanned], [-2, 2, -4]);
    assert.deepEqual(s.warnings, ["negative", "shortage"]);
  });

  test("below the minimum is low; at it is not", () => {
    assert.deepEqual(stockDetail(input({ purchases: [buy({ quantity: 4.9 })] }, { minQuantity: 5 })).warnings, ["low"]);
    assert.deepEqual(stockDetail(input({ purchases: [buy({ quantity: 5 })] }, { minQuantity: 5 })).warnings, []);
    assert.deepEqual(stockDetail(input({}, { minQuantity: 5 })).warnings, ["low"], "nothing at all is below the minimum");
  });

  test("a purchase line whose unit does not convert is shown, not counted", () => {
    const s = stockDetail(input({ purchases: [buy({ id: "ok", quantity: 2 }), buy({ id: "bags", quantity: 3, unit: "su", createdAt: "2026-03-01T11:00:00Z" })] }));
    assert.equal(s.quantity, 2);
    assert.equal(s.unconverted, 1);
    assert.deepEqual(s.warnings, ["unconverted"]);
    const skipped = s.movements.find((m) => m.id === "bags")!;
    assert.deepEqual([skipped.skipped, skipped.change, skipped.balance], [true, 0, 2]);
  });

  test("the register: past the use-up date or withdrawn while in stock is a warning; the use-up period a note", () => {
    const register = { authorisedUntil: "2026-01-31", saleUntil: "2026-07-31", useUntil: "2026-12-31", withdrawnOn: null };
    const stocked = { purchases: [buy({ quantity: 1 })] };
    assert.deepEqual(stockDetail(input({ ...stocked, today: "2026-08-15" }, { register })).warnings, ["use_up"]);
    assert.equal(stockDetail(input({ ...stocked, today: "2026-08-15" }, { register })).useUntil, "2026-12-31");
    assert.deepEqual(stockDetail(input({ ...stocked, today: "2027-01-01" }, { register })).warnings, ["expired"]);
    assert.equal(stockDetail(input({ ...stocked, today: "2027-01-01" }, { register })).registerStatus, "expired");
    assert.deepEqual(stockDetail(input({ ...stocked }, { register: { ...register, authorisedUntil: null, saleUntil: null, useUntil: null, withdrawnOn: "2026-05-01" } })).warnings, ["expired"]);
    assert.deepEqual(stockDetail(input({ today: "2027-01-01" }, { register })).warnings, [], "nothing left: nothing to warn about");
    assert.equal(stockDetail(input()).registerStatus, null);
  });
});

describe("stock value, first in, first out", () => {
  test("what is on hand is the newest of what came in, each part at its own price, rounded to the grosz once per part", () => {
    const s = stockDetail(
      input({
        purchases: [buy({ id: "old", date: "2026-01-10", quantity: 3, grossAmount: 10000 }), buy({ id: "new", date: "2026-03-10", quantity: 3, grossAmount: 20000 })],
        uses: [use({ date: "2026-04-01", quantity: 2 })],
      }),
    );
    assert.equal(s.quantity, 4);
    assert.deepEqual(
      s.layers!.map((l) => [l.id, l.quantity, l.amount]),
      [
        ["new", 3, 20000],
        ["old", 1, 3333],
      ],
    );
    assert.deepEqual(s.value, { amount: 23333, unpriced: 0, basis: "gross" });
  });

  test("the farm's basis picks net or gross", () => {
    const s = stockDetail(input({ purchases: [buy({ quantity: 10 })], uses: [use({ quantity: 5 })], basis: "net" }));
    assert.equal(s.value!.amount, 50000);
    assert.equal(s.movements[0]!.amount, 100000);
  });

  test("an entry's surplus is priced by the price rule: the latest purchase on or before its day, else the first after it", () => {
    const s = stockDetail(
      input({
        purchases: [buy({ id: "later", date: "2026-05-01", quantity: 10, grossAmount: 50000 })],
        uses: [use({ date: "2026-05-02", quantity: 10 })],
        entries: [entry({ id: "open", kind: "opening", date: "2026-01-01", quantity: 4 })],
      }),
    );
    assert.equal(s.quantity, 4);
    assert.deepEqual(
      s.layers!.map((l) => [l.source, l.quantity, l.amount, l.priceDate]),
      [
        ["purchase", 4, 20000, "2026-05-01"],
      ],
      "the opening stock was used first; what is left is from the purchase",
    );
    const counted = stockDetail(input({ purchases: [buy({ date: "2026-02-01", quantity: 10, grossAmount: 50000 })], entries: [entry({ date: "2026-03-01", quantity: 12 })] }));
    assert.deepEqual(
      counted.layers!.map((l) => [l.source, l.quantity, l.amount, l.priceDate]),
      [
        ["count", 2, 10000, "2026-02-01"],
        ["purchase", 10, 50000, "2026-02-01"],
      ],
    );
  });

  test("without any purchase an opening stock has no price; the value says how much is unpriced", () => {
    const s = stockDetail(input({ entries: [entry({ kind: "opening", quantity: 7.5 })] }));
    assert.deepEqual(s.value, { amount: 0, unpriced: 7.5, basis: "gross" });
    assert.deepEqual(s.layers!.map((l) => l.amount), [null]);
  });

  test("without the basis (employees) there is no value, price or seller at all", () => {
    const s = stockDetail(input({ purchases: [buy({})], uses: [use({})], basis: null }));
    assert.equal(s.quantity, 9);
    assert.equal(s.value, null);
    assert.equal(s.layers, null);
    assert.deepEqual([s.movements[0]!.amount, s.movements[0]!.counterparty, s.movements[0]!.documentNo], [null, null, null]);
    assert.ok(!("movements" in stockSummary(input({ basis: null }))));
  });
});

describe("the stock list and inputs", () => {
  test("an archived product is listed only with something on hand, missing or planned", () => {
    const archived = { archived: true };
    assert.equal(stockListed(stockSummary(input({}, archived))), false);
    assert.equal(stockListed(stockSummary(input({ purchases: [buy({})] }, archived))), true);
    assert.equal(stockListed(stockSummary(input({ uses: [use({})] }, archived))), true);
    assert.equal(stockListed(stockSummary(input({ planned: [use({})] }, archived))), true);
    assert.equal(stockListed(stockSummary(input())), true);
  });

  test("an entry is a kind, a day, a quantity of zero or more and a unit", () => {
    assert.deepEqual(stockEntryInput.parse({ kind: "count", date: "2026-04-01", quantity: 0, unit: "l" }), { kind: "count", date: "2026-04-01", quantity: 0, unit: "l", note: null });
    for (const bad of [{ kind: "loss" }, { quantity: -1 }, { date: "2026-02-30" }, { unit: "pcs" }, { note: "a\0b" }]) {
      assert.equal(stockEntryInput.safeParse({ kind: "count", date: "2026-04-01", quantity: 1, unit: "l", ...bad }).success, false, JSON.stringify(bad));
    }
    assert.deepEqual(stockMinimumInput.parse({}), { minQuantity: null });
    assert.equal(stockMinimumInput.safeParse({ minQuantity: -1 }).success, false);
  });
});
