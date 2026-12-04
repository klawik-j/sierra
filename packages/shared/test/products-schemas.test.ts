import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { productInput } from "../src/features/products/schemas";
import { chars, issues, parsed } from "./helpers";

describe("product input", () => {
  test("a product needs a name, a kind and a unit; the rest is optional", () => {
    assert.deepEqual(parsed(productInput, { name: " Roundup 360 Plus ", kind: "plant_protection", unit: "l", registrationNo: " R-12/2019 " }), {
      name: "Roundup 360 Plus",
      kind: "plant_protection",
      unit: "l",
      registrationNo: "R-12/2019",
      activeSubstance: null,
      notes: null,
      registerId: null,
    });
    assert.deepEqual(issues(productInput, { name: " ", kind: "fertilizer", unit: "kg" }), ["name:too_small"]);
    assert.deepEqual(issues(productInput, { name: "x", kind: "fuel", unit: "kg" }), ["kind:invalid_value"]);
    assert.deepEqual(issues(productInput, { name: "x", kind: "seed", unit: "bag" }), ["unit:invalid_value"]);
    assert.deepEqual(issues(productInput, { name: chars(121), kind: "seed", unit: "su" }), ["name:too_big"]);
  });
});
