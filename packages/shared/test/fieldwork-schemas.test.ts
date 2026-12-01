import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cropInput, cropUpdate, treatmentInput, yieldInput } from "../src/features/fieldwork/schemas";
import { issues, parsed } from "./helpers";

const treatment = { fieldId: "f1", season: 2027, kind: "spraying", date: "2026-09-20", areaHa: 4.5 };

describe("crop input", () => {
  test("a crop from the list on a field in a season; the whole field unless an area is given", () => {
    assert.deepEqual(parsed(cropInput, { fieldId: "f1", season: 2027, crop: "winter_wheat" }), {
      fieldId: "f1",
      season: 2027,
      crop: "winter_wheat",
      name: null,
      variety: null,
      role: "main",
      areaHa: null,
      notes: null,
    });
    assert.equal(parsed(cropInput, { fieldId: "f1", season: 2027, crop: "catch_crop", role: "catch", areaHa: 2 }).areaHa, 2);
  });

  test("a crop that is not on the list is named by the farm", () => {
    assert.deepEqual(issues(cropInput, { fieldId: "f1", season: 2027, crop: "other" }), ["name:custom"]);
    assert.equal(parsed(cropInput, { fieldId: "f1", season: 2027, crop: "other", name: "Facelia" }).name, "Facelia");
    assert.deepEqual(issues(cropUpdate, { season: 2027, crop: "other", name: " " }), ["name:custom"]);
  });

  test("seasons are harvest years, areas are positive, crops come from the list", () => {
    assert.deepEqual(issues(cropInput, { fieldId: "f1", season: 2027.5, crop: "oats" }), ["season:invalid_type"]);
    assert.deepEqual(issues(cropInput, { fieldId: "f1", season: 1800, crop: "oats" }), ["season:too_small"]);
    assert.deepEqual(issues(cropInput, { fieldId: "f1", season: 2027, crop: "oats", areaHa: 0 }), ["areaHa:too_small"]);
    assert.deepEqual(issues(cropInput, { fieldId: "f1", season: 2027, crop: "tobacco" }), ["crop:invalid_value"]);
    assert.deepEqual(issues(cropInput, { fieldId: "f1", season: 2027, crop: "oats", role: "second" }), ["role:invalid_value"]);
  });
});

describe("treatment input", () => {
  test("the minimum: field, season, kind, day and area", () => {
    const value = parsed(treatmentInput, treatment);
    assert.deepEqual(value.products, []);
    assert.deepEqual(value.machineIds, []);
    assert.equal(value.cropId, null);
    assert.equal(value.startTime, null);
  });

  test("each product gives a dose per hectare, a total, or both", () => {
    const value = parsed(treatmentInput, { ...treatment, products: [{ productId: "p1", dose: 2.5 }, { productId: "p2", quantity: 10 }] });
    assert.deepEqual(value.products, [
      { productId: "p1", dose: 2.5, quantity: null },
      { productId: "p2", dose: null, quantity: 10 },
    ]);
    assert.deepEqual(issues(treatmentInput, { ...treatment, products: [{ productId: "p1" }] }), ["products.0.dose:custom"]);
    assert.deepEqual(issues(treatmentInput, { ...treatment, products: [{ productId: "p1", dose: 0 }] }), ["products.0.dose:too_small"]);
  });

  test("the spraying record: start time, reason, growth stage, water", () => {
    const value = parsed(treatmentInput, { ...treatment, startTime: "06:30", reason: "Chwasty dwuliścienne", bbch: 13, waterLPerHa: 200 });
    assert.equal(value.startTime, "06:30");
    assert.equal(value.bbch, 13);
    assert.deepEqual(issues(treatmentInput, { ...treatment, startTime: "24:00" }), ["startTime:invalid_format"]);
    assert.deepEqual(issues(treatmentInput, { ...treatment, bbch: 100 }), ["bbch:too_big"]);
  });

  test("day and area are required and real", () => {
    assert.deepEqual(issues(treatmentInput, { ...treatment, date: "2026-02-30" }), ["date:invalid_format"]);
    assert.deepEqual(issues(treatmentInput, { ...treatment, areaHa: 0 }), ["areaHa:too_small"]);
    assert.deepEqual(issues(treatmentInput, { ...treatment, kind: "mowing" }), ["kind:invalid_value"]);
  });
});

describe("yield input", () => {
  test("a total in a unit, from an area", () => {
    const value = parsed(yieldInput, { fieldId: "f1", season: 2026, areaHa: 4, quantity: 32.4, unit: "t" });
    assert.equal(value.output, "main");
    assert.equal(value.date, null);
    assert.deepEqual(issues(yieldInput, { fieldId: "f1", season: 2026, areaHa: 4, quantity: 0, unit: "t" }), ["quantity:too_small"]);
    assert.deepEqual(issues(yieldInput, { fieldId: "f1", season: 2026, areaHa: 4, quantity: 3, unit: "bushel" }), ["unit:invalid_value"]);
    assert.deepEqual(issues(yieldInput, { fieldId: "f1", season: 2026, areaHa: 4, quantity: 3, unit: "t", moisturePct: 101 }), ["moisturePct:too_big"]);
  });
});
