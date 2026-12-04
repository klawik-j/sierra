import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { RegisterProductDto } from "@sierra/shared";
import { issueText } from "../src/features/fieldwork/LabelChecks";
import { lineDose, newLine } from "../src/features/fieldwork/TreatmentProducts";
import { fromRegister } from "../src/features/products/ProductForm";
import { Highlight, statusDay } from "../src/features/products/RegisterParts";
import { fakeT } from "./helpers";

const entry: RegisterProductDto = {
  id: "e7c1edcd",
  name: "1,4 Bulwa",
  registrationNo: "R-85/2021 h.r.",
  kind: "Regulator wzrostu",
  holder: "DormFresh Ltd",
  substances: "1,4-dimetylonaftalen - 980 g",
  authorisedUntil: "2025-11-15",
  saleUntil: "2026-05-15",
  useUntil: "2027-05-15",
  withdrawnOn: null,
  unit: "l",
  labelUrl: "https://www.gov.pl/rolnictwo/a-b1",
};

describe("a product from the register", () => {
  test("a new product takes everything from the entry and keeps the link", () => {
    assert.deepEqual(fromRegister(entry), { name: "1,4 Bulwa", kind: "plant_protection", unit: "l", registrationNo: "R-85/2021 h.r.", activeSubstance: "1,4-dimetylonaftalen - 980 g", registerId: "e7c1edcd" });
  });

  test("a product being linked keeps the farm's name and unit", () => {
    assert.deepEqual(fromRegister(entry, { name: "Bulwa (magazyn)", unit: "ml" }), { name: "Bulwa (magazyn)", kind: "plant_protection", unit: "ml", registrationNo: "R-85/2021 h.r.", activeSubstance: "1,4-dimetylonaftalen - 980 g", registerId: "e7c1edcd" });
    assert.equal(fromRegister(entry, { name: "", unit: "l" }).name, "1,4 Bulwa", "an empty name is filled");
    assert.equal(fromRegister({ ...entry, substances: "x".repeat(400) }).activeSubstance.length, 300, "within what a product holds");
    assert.equal(fromRegister({ ...entry, substances: null }).activeSubstance, "");
  });

  test("the day a status is about", () => {
    assert.equal(statusDay(entry, "authorised"), "2025-11-15");
    assert.equal(statusDay(entry, "sale_off"), "2026-05-15");
    assert.equal(statusDay(entry, "use_up"), "2027-05-15");
    assert.equal(statusDay(entry, "expired"), "2027-05-15");
    assert.equal(statusDay({ ...entry, withdrawnOn: "2026-12-31" }, "withdrawn"), "2026-12-31");
  });
});

describe("the dose a line is checked at", () => {
  test("typed per hectare, worked out from a total, or as recorded", () => {
    assert.equal(lineDose(newLine("p", { dose: "1,5" }), 4), 1.5);
    assert.equal(lineDose(newLine("p", { quantity: "6", from: "quantity" }), 4), 1.5);
    assert.equal(lineDose(newLine("p", { quantity: "6", from: "quantity" }), null), null);
    assert.equal(lineDose(newLine("p", { dose: "2", quantity: "8", from: "stored", stored: { dose: 2, quantity: 8 } }), 10), 2);
    assert.equal(lineDose(newLine("p", { dose: "" }), 4), null);
  });
});

describe("label warnings in words", () => {
  const fmt = { day: (d: string) => `<${d}>`, number: (n: number) => String(n).replace(".", ",") };
  test("each issue names what the user must know", () => {
    assert.equal(issueText(fakeT, fmt, { kind: "crop", crop: "potatoes" }), 'label.crop{"crop":"crop.potatoes"}');
    assert.equal(issueText(fakeT, fmt, { kind: "dose", crop: "winter_wheat", max: 1.25, unit: "l" }), 'label.dose{"max":"1,25","unit":"unit.l","crop":"crop.winter_wheat"}');
    assert.equal(issueText(fakeT, fmt, { kind: "dose", crop: null, max: 30, unit: "g" }), 'label.doseAny{"max":"30","unit":"unit.g"}');
    assert.equal(issueText(fakeT, fmt, { kind: "status", status: "expired", until: "2027-05-15" }), 'label.expired{"date":"<2027-05-15>"}');
    assert.equal(issueText(fakeT, fmt, { kind: "status", status: "withdrawn", until: "2026-12-31" }), 'label.withdrawn{"date":"<2026-12-31>"}');
    assert.equal(issueText(fakeT, fmt, { kind: "ending", status: "use_up", until: null }), 'label.ending{"date":""}');
  });
});

describe("search matches", () => {
  const html = (text: string, query: string) => renderToString(createElement(Highlight, { text, query }));
  test("every typed word is marked, whatever its case and Polish letters", () => {
    assert.equal(html("Żyto ozime", "zyto").replace(/ class="[^"]*"/g, ""), "<mark>Żyto</mark> ozime");
    assert.equal(html("chlorek chlormekwatu - 750 g", "CHLORMEKWAT 750").replace(/ class="[^"]*"/g, ""), "chlorek <mark>chlormekwat</mark>u - <mark>750</mark> g");
    assert.equal(html("Tebu 250 EW", ""), "Tebu 250 EW");
    assert.equal(html("Tebu 250 EW", "xyz"), "Tebu 250 EW");
  });
});
