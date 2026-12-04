import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { stockDetail, stockSummary, type StockDto, type StockInput } from "@sierra/shared";
import { expectedOn, filterStock, quantityText, sortStock, stateLabel, stockCsv, stockState, toneOf, warningFixes, warningText } from "../src/features/stock/logic";
import { en } from "../src/core/i18n/en";
import { pl } from "../src/core/i18n/pl";
import type { TFn } from "../src/core/i18n";

const translator =
  (dict: Record<string, string>): TFn =>
  (key: string, vars?: Record<string, string | number>) => {
    let text = dict[key] ?? key;
    for (const [k, v] of Object.entries(vars ?? {})) text = text.replaceAll(`{${k}}`, String(v));
    return text;
  };
const t = translator(pl as Record<string, string>);
const tEn = translator(en as Record<string, string>);
const day = (d: string) => d.split("-").reverse().join(".");

const base = (over: Partial<StockInput> = {}, product: Partial<StockInput["product"]> = {}): StockInput => ({
  product: { id: "p", name: "Środek", kind: "plant_protection", unit: "l", archived: false, minQuantity: null, register: null, ...product },
  purchases: [],
  uses: [],
  planned: [],
  entries: [],
  basis: "gross",
  today: "2026-06-01",
  ...over,
});
const buy = (quantity: number, date = "2026-03-01", grossAmount = 10000) => ({ id: `b${quantity}${date}`, purchaseId: "d", date, createdAt: `${date}T10:00:00Z`, counterparty: "Agro", documentNo: null, quantity, unit: "l" as const, netAmount: grossAmount, grossAmount });
const use = (quantity: number, date = "2026-04-01", id = `u${quantity}${date}`) => ({ treatmentId: id, groupId: null, kind: "spraying" as const, date, createdAt: `${date}T12:00:00Z`, fieldId: "f", fieldName: "Pole", fieldDeleted: false, quantity });
const row = (name: string, over: Partial<StockDto> = {}): StockDto => ({ ...stockSummary(base({}, { name, id: name })), ...over });

describe("stock on screen", () => {
  test("quantities with their unit, up to three decimals, in the user's language", () => {
    assert.equal(quantityText(t, "pl", 1250.5, "kg"), "1250,5 kg", "Polish groups from five digits");
    assert.equal(quantityText(t, "pl", 12500, "kg"), "12\u00a0500 kg");
    assert.equal(quantityText(tEn, "en", 1250.5, "kg"), "1,250.5 kg");
    assert.equal(quantityText(t, "pl", 0.1234, "l"), "0,123 l");
    assert.equal(quantityText(t, "pl", -2, "su"), "\u22122 j.s.");
  });

  test("the first state shown is the most urgent warning, else nothing left or in stock; red for what blocks, amber for plans", () => {
    assert.equal(stockState({ warnings: ["negative", "shortage"], quantity: -1 }), "negative");
    assert.equal(stockState({ warnings: [], quantity: 0 }), "empty");
    assert.equal(stockState({ warnings: [], quantity: 3 }), "ok");
    assert.deepEqual(["negative", "expired", "shortage", "low", "use_up", "unconverted", "empty", "ok"].map((s) => toneOf(s as never)), ["danger", "danger", "warn", "warn", "warn", "info", "muted", "primary"]);
  });

  test("each warning says what is wrong with the numbers", () => {
    const negative = stockSummary(base({ purchases: [buy(1)], uses: [use(3.5)] }));
    assert.equal(warningText(t, "pl", negative, "negative", day), "Zużyto o 2,5 l więcej, niż kupiono. Pewnie brakuje zakupu albo stanu początkowego.");
    const short = stockSummary(base({ purchases: [buy(10)], planned: [use(14, "2026-07-01")] }));
    assert.equal(warningText(t, "pl", short, "shortage", day), "Do zaplanowanych zabiegów brakuje 4 l (potrzeba 14 l, jest 10 l).");
    const low = stockSummary(base({ purchases: [buy(1)] }, { minQuantity: 5 }));
    assert.equal(warningText(tEn, "en", low, "low", day), "Below the minimum: 1 l in stock, minimum 5 l.");
    const register = { authorisedUntil: "2026-01-31", saleUntil: "2026-03-31", useUntil: "2026-12-31", withdrawnOn: null };
    const useUp = stockSummary(base({ purchases: [buy(2)] }, { register }));
    assert.equal(warningText(t, "pl", useUp, "use_up", day), "Środek jest w okresie na zużycie: 2 l trzeba zużyć do 31.12.2026.");
    assert.equal(stateLabel(t, useUp, "use_up", day), "Zużyj do 31.12.2026");
    const withdrawn = stockSummary(base({ purchases: [buy(2)] }, { register: { ...register, withdrawnOn: "2026-05-01" } }));
    assert.match(warningText(t, "pl", withdrawn, "expired", day), /wycofano z rejestru/);
  });

  test("a warning's fixes depend on what the user may do", () => {
    const all = { purchases: true, stock: true };
    assert.deepEqual(warningFixes("negative", all), ["purchase", "opening", "count"]);
    assert.deepEqual(warningFixes("negative", { purchases: false, stock: true }), ["opening", "count"]);
    assert.deepEqual(warningFixes("negative", { purchases: false, stock: false }), []);
    assert.deepEqual(warningFixes("shortage", all), ["purchase"]);
    assert.deepEqual(warningFixes("expired", all), ["product", "count"]);
    assert.deepEqual(warningFixes("expired", all, true), ["count"], "on the product's page it is already open");
    assert.deepEqual(warningFixes("use_up", { purchases: false, stock: false }), ["product"]);
    assert.deepEqual(warningFixes("unconverted", { purchases: false, stock: true }), []);
  });
});

describe("the stock list", () => {
  const rows = [row("Bravo", { quantity: 5, kind: "fertilizer", lastMovement: "2026-03-01", value: { amount: 900, unpriced: 0, basis: "gross" } }), row("alfa", { quantity: -2, warnings: ["negative"], value: null }), row("Ćma", { quantity: 5, lastMovement: null, value: { amount: 100, unpriced: 0, basis: "gross" } })];

  test("sorted by any column, ties by name, rows without the value last", () => {
    assert.deepEqual(sortStock(rows, "name", "asc").map((r) => r.name), ["alfa", "Bravo", "Ćma"]);
    assert.deepEqual(sortStock(rows, "name", "desc").map((r) => r.name), ["Ćma", "Bravo", "alfa"]);
    assert.deepEqual(sortStock(rows, "quantity", "desc").map((r) => r.name), ["Bravo", "Ćma", "alfa"]);
    assert.deepEqual(sortStock(rows, "quantity", "asc").map((r) => r.name), ["alfa", "Bravo", "Ćma"]);
    assert.deepEqual(sortStock(rows, "value", "desc").map((r) => r.name), ["Bravo", "Ćma", "alfa"]);
    assert.deepEqual(sortStock(rows, "value", "asc").map((r) => r.name), ["Ćma", "Bravo", "alfa"]);
    assert.deepEqual(sortStock(rows, "lastMovement", "asc").map((r) => r.name), ["Bravo", "alfa", "Ćma"]);
  });

  test("filtered by kind and by needing attention", () => {
    assert.deepEqual(filterStock(rows, "fertilizer").map((r) => r.name), ["Bravo"]);
    assert.deepEqual(filterStock(rows, "all", true).map((r) => r.name), ["alfa"]);
    assert.equal(filterStock(rows, "seed").length, 0);
  });

  test("CSV in Polish: semicolons, decimal commas, values only for whoever sees them", () => {
    const csv = stockCsv([row("Mocznik", { quantity: 12.5, unit: "kg", kind: "fertilizer", value: { amount: 123456, unpriced: 0.5, basis: "gross" }, warnings: ["low"], minQuantity: 20 }), row("Stary", { archived: true, quantity: 1 })], t, "pl");
    const [header, first, second] = csv.replace("\ufeff", "").trim().split("\r\n");
    assert.ok(csv.startsWith("\ufeff"));
    assert.equal(header, '"Środek";"Rodzaj";"Jednostka";"Stan";"Kupiono";"Zużyto";"Korekty";"Zaplanowano";"Po zabiegach";"Minimum";"Wartość (zł)";"Ilość bez ceny";"Ostatni ruch";"Uwagi"');
    assert.equal(first, '"Mocznik";"Nawóz";"kg";12,5;0;0;0;0;0;20;1234,56;0,5;;"Poniżej minimum"');
    assert.ok(second!.startsWith('"Stary (w archiwum)"'));
    const employee = stockCsv([row("Mocznik", { value: null })], tEn, "en");
    assert.ok(!employee.includes("Value"));
    assert.ok(employee.includes('"Product","Kind","Unit","Stock"'));
  });
});

describe("what the records say when a stock is entered", () => {
  const s = stockDetail(
    base({
      purchases: [buy(10, "2026-03-01")],
      uses: [use(2, "2026-04-01"), use(1, "2026-05-01")],
      entries: [{ id: "c", productId: "p", kind: "count", date: "2026-04-15", quantity: 7.5, unit: "l", note: null, createdBy: null, createdAt: "2026-04-15T18:00:00Z" }],
    }),
  );

  test("a count is the end of its day, an opening stock its start", () => {
    assert.equal(expectedOn(s.movements, "l", "2026-03-01", "opening"), 0);
    assert.equal(expectedOn(s.movements, "l", "2026-03-01", "count"), 10);
    assert.equal(expectedOn(s.movements, "l", "2026-04-01", "count"), 8);
    assert.equal(expectedOn(s.movements, "l", "2026-04-20", "count"), 7.5, "after the earlier count");
    assert.equal(expectedOn(s.movements, "l", "2026-06-01", "count"), 6.5);
  });

  test("the entry being edited is left out, and what follows it is added up again exactly", () => {
    assert.equal(expectedOn(s.movements, "l", "2026-06-01", "count", "c"), 7);
    assert.equal(expectedOn(s.movements, "l", "2026-04-15", "count", "c"), 8);
  });
});
