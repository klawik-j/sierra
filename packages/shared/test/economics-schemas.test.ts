import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { costInput, purchaseInput, revenueInput } from "../src/index";

const doc = { date: "2026-11-12", season: 2027, netAmount: 10000, vatRate: "23", grossAmount: 12300 };

describe("purchaseInput", () => {
  const line = { productId: "p1", quantity: 2, unit: "t", netAmount: 380000, vatRate: "8", grossAmount: 410400 };

  test("a document with lines; empty optional text becomes null", () => {
    const got = purchaseInput.parse({ date: "2026-11-12", counterparty: " Agro-Handel ", documentNo: "", lines: [line] });
    assert.equal(got.counterparty, "Agro-Handel");
    assert.equal(got.documentNo, null);
    assert.equal(got.contactId, null);
    assert.equal(got.lines[0]!.description, null);
  });

  test("needs a line, a positive quantity and whole grosze", () => {
    assert.equal(purchaseInput.safeParse({ date: "2026-11-12", lines: [] }).success, false);
    assert.equal(purchaseInput.safeParse({ date: "2026-11-12", lines: [{ ...line, quantity: 0 }] }).success, false);
    assert.equal(purchaseInput.safeParse({ date: "2026-11-12", lines: [{ ...line, netAmount: 10.5 }] }).success, false);
    assert.equal(purchaseInput.safeParse({ date: "2026-11-12", lines: [{ ...line, unit: "dt" }] }).success, false);
    assert.equal(purchaseInput.safeParse({ date: "2026-02-30", lines: [line] }).success, false);
  });
});

describe("costInput targets", () => {
  test("the whole farm, a field with or without a crop, or a crop across fields", () => {
    assert.equal(costInput.parse({ ...doc, category: "tax" }).fieldId, null);
    assert.equal(costInput.parse({ ...doc, category: "rent", fieldId: "f1", cropId: "c1" }).cropId, "c1");
    assert.equal(costInput.parse({ ...doc, category: "insurance", crop: "winter_wheat" }).crop, "winter_wheat");
  });

  test("a crop needs its field; a field and a crop across fields exclude each other; `other` needs a name", () => {
    const paths = (body: object) => (costInput.safeParse(body).error?.issues ?? []).map((i) => i.path.join("."));
    assert.deepEqual(paths({ ...doc, category: "rent", cropId: "c1" }), ["fieldId"]);
    assert.deepEqual(paths({ ...doc, category: "rent", fieldId: "f1", crop: "oats" }), ["crop"]);
    assert.deepEqual(paths({ ...doc, category: "rent", crop: "other" }), ["cropName"]);
    assert.deepEqual(paths({ ...doc, category: "fun" }), ["category"]);
  });
});

describe("revenueInput", () => {
  test("a sale names a crop, a quantity and a unit; the output defaults to the main crop", () => {
    const got = revenueInput.parse({ ...doc, kind: "sale", crop: "winter_wheat", quantity: 20, unit: "t" });
    assert.equal(got.output, "main");
    assert.equal(got.quantity, 20);
  });

  test("a sale without a crop or quantity, or on a field, is refused", () => {
    const paths = (body: object) => (revenueInput.safeParse(body).error?.issues ?? []).map((i) => i.path.join(".")).sort();
    assert.deepEqual(paths({ ...doc, kind: "sale" }), ["crop", "quantity", "unit"]);
    assert.deepEqual(paths({ ...doc, kind: "valuation", fieldId: "f1", crop: "oats", quantity: 1, unit: "t" }), ["crop", "fieldId"]);
  });

  test("a subsidy drops quantities it does not use", () => {
    const got = revenueInput.parse({ ...doc, kind: "subsidy", quantity: 5, unit: "t", output: "straw" });
    assert.equal(got.quantity, null);
    assert.equal(got.unit, null);
    assert.equal(got.output, null);
  });
});
