import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { KsefInvoiceDto, KsefLineDto } from "@sierra/shared";
import { addedQuantity, choiceProblem, connectionState, decidableLines, defaultFrom, expiresWithin, initialChoices, lineAmounts, positive, toDecisions, tokenHints } from "../src/features/ksef/logic";

const line = (over: Partial<KsefLineDto>): KsefLineDto => ({
  id: "l",
  position: 1,
  description: "Roundup 360 Plus 5L",
  code: null,
  unit: "szt.",
  quantity: 4,
  unitPrice: 189,
  netAmount: 75600,
  grossAmount: 81648,
  vatRate: "8",
  before: false,
  action: null,
  productId: null,
  productName: null,
  packSize: null,
  packUnit: null,
  costCategory: null,
  costId: null,
  suggestion: null,
  ...over,
});

const invoice = (lines: KsefLineDto[], correction: KsefInvoiceDto["correction"] = null) => ({ lines, correction }) as KsefInvoiceDto;

describe("the lines to decide on", () => {
  test("every line of an invoice; of a correction only its new items, with the group's amounts", () => {
    const lines = [line({ id: "a" }), line({ id: "b", before: true })];
    assert.deepEqual(
      decidableLines(invoice(lines)).map((l) => l.id),
      ["a"],
    );
    const kor = invoice(lines, { original: null, changes: [], unmatched: [{ lineId: "b", description: "x", quantity: 2, netAmount: 10, grossAmount: 12 }] });
    assert.deepEqual(
      decidableLines(kor).map((l) => l.id),
      ["b"],
    );
    assert.deepEqual(lineAmounts(kor, lines[1]!), { quantity: 2, netAmount: 10, grossAmount: 12 });
    assert.deepEqual(lineAmounts(kor, lines[0]!), { quantity: 4, netAmount: 75600, grossAmount: 81648 });
  });

  test("each starts with the suggestion, the pack size written the user's way", () => {
    const inv = invoice([
      line({ id: "p", suggestion: { source: "remembered", action: "product", productId: "x", packSize: 0.5, packUnit: "l", costCategory: null, register: null } }),
      line({ id: "c", suggestion: { source: "keywords", action: "cost", productId: null, packSize: null, packUnit: null, costCategory: "fuel", register: null } }),
      line({ id: "n" }),
    ]);
    assert.deepEqual(initialChoices(inv, "pl"), {
      p: { action: "product", productId: "x", packSize: "0,5", packUnit: "l", category: null },
      c: { action: "cost", productId: null, packSize: "", packUnit: null, category: "fuel" },
      n: { action: null, productId: null, packSize: "", packUnit: null, category: null },
    });
    assert.equal(initialChoices(inv, "en").p!.packSize, "0.5");
  });
});

describe("whether a line can be sent", () => {
  const amounts = { quantity: 4, netAmount: 75600, grossAmount: 81648 };
  const choice = { action: "product" as const, productId: "x", packSize: "5", packUnit: "l" as const, category: null };

  test("a product in pieces needs a pack size of the product's kind", () => {
    assert.equal(choiceProblem(line({}), amounts, choice, "l"), null);
    assert.deepEqual(addedQuantity(line({}), 4, choice, "l"), { quantity: 20, unit: "l" });
    assert.equal(choiceProblem(line({}), amounts, { ...choice, packSize: "" }, "l"), "pack");
    assert.equal(choiceProblem(line({}), amounts, { ...choice, packUnit: "kg" }, "l"), "pack");
    assert.deepEqual(addedQuantity(line({}), 4, { ...choice, packUnit: null }, "l"), { quantity: 20, unit: "l" }, "without a unit, the product's");
    assert.equal(choiceProblem(line({ unit: "t" }), { ...amounts, quantity: 2.5 }, { ...choice, packSize: "" }, "kg"), null, "tonnes need none for a product in kg");
  });

  test("undecided, no product, no category, money taken off", () => {
    assert.equal(choiceProblem(line({}), amounts, undefined, null), "undecided");
    assert.equal(choiceProblem(line({}), amounts, { ...choice, productId: null }, null), "product");
    assert.equal(choiceProblem(line({}), amounts, { ...choice, action: "cost" }, null), "category");
    assert.equal(choiceProblem(line({}), amounts, { ...choice, action: "cost", category: "fuel" }, null), null);
    assert.equal(choiceProblem(line({}), { ...amounts, netAmount: -1 }, { ...choice, action: "cost", category: "fuel" }, null), "negative");
    assert.equal(choiceProblem(line({}), { ...amounts, netAmount: -1 }, { ...choice, action: "ignore" }, null), null);
  });

  test("the decisions sent", () => {
    const lines = [line({ id: "a" }), line({ id: "b" }), line({ id: "c" }), line({ id: "d" })];
    const sent = toDecisions(
      lines,
      {
        a: { ...choice, packSize: "2,5", packUnit: null },
        b: { ...choice, packSize: "" },
        c: { action: "cost", productId: null, packSize: "", packUnit: null, category: "repairs" },
        d: { action: "ignore", productId: null, packSize: "", packUnit: null, category: null },
      },
      () => "l",
    );
    assert.deepEqual(sent, [
      { lineId: "a", action: "product", productId: "x", packSize: 2.5, packUnit: "l" },
      { lineId: "b", action: "product", productId: "x", packSize: null, packUnit: null },
      { lineId: "c", action: "cost", category: "repairs" },
      { lineId: "d", action: "ignore" },
    ]);
  });

  test("typed numbers", () => {
    assert.equal(positive("0,5"), 0.5);
    assert.equal(positive(" 20 "), 20);
    assert.equal(positive("0"), null);
    assert.equal(positive(""), null);
    assert.equal(positive("abc"), null);
  });
});

describe("the connection", () => {
  const now = new Date("2026-12-04T12:00:00Z");
  const base = { connected: true, state: "ok" as const, syncing: false, tokenValidTo: "2027-06-01T00:00:00Z" };

  test("its state, most pressing first", () => {
    assert.deepEqual(connectionState({ ...base, connected: false }, now), { tone: "muted", key: "off" });
    assert.deepEqual(connectionState({ ...base, syncing: true, state: "reconnect" }, now), { tone: "info", key: "syncing" });
    assert.deepEqual(connectionState({ ...base, state: "reconnect" }, now), { tone: "danger", key: "reconnect" });
    assert.deepEqual(connectionState({ ...base, state: "error" }, now), { tone: "warn", key: "error" });
    assert.deepEqual(connectionState({ ...base, tokenValidTo: "2026-12-20T00:00:00Z" }, now), { tone: "warn", key: "expiring" });
    assert.deepEqual(connectionState(base, now), { tone: "primary", key: "ok" });
  });

  test("expiry, a pasted token's hints, the first day offered", () => {
    assert.equal(expiresWithin(null, 30, now), false);
    assert.equal(expiresWithin("2027-01-02T00:00:00Z", 30, now), true);
    assert.deepEqual(tokenHints(" 20261204-EC-1|nip-6278583439|exp-20270103|ab\n cd "), { nip: "6278583439", expiry: "2027-01-03" });
    assert.deepEqual(tokenHints("rubbish"), { nip: null, expiry: null });
    assert.equal(defaultFrom("2026-12-04"), "2026-01-01");
  });
});
