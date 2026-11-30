import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { contactCategories } from "../src/features/contacts/enums";
import { contactInput } from "../src/features/contacts/schemas";
import { chars, issues, parsed } from "./helpers";

describe("contactInput", () => {
  const blank = { company: null, category: "other", phone: null, phone2: null, email: null, address: null, website: null, notes: null };

  test("a contact only needs a name; the category defaults to other", () => {
    assert.deepEqual(parsed(contactInput, { name: " Jan Kowalski " }), { name: "Jan Kowalski", ...blank });
  });

  test("an empty or missing e-mail becomes null; a given one is normalised", () => {
    assert.equal(parsed(contactInput, { name: "Jan", email: "" }).email, null);
    assert.equal(parsed(contactInput, { name: "Jan", email: null }).email, null);
    assert.equal(parsed(contactInput, { name: "Jan", email: " Jan@Example.PL " }).email, "jan@example.pl");
    assert.deepEqual(issues(contactInput, { name: "Jan", email: "jan(at)example.pl" }), ["email:invalid_format"]);
  });

  test("accepts every contact category and rejects unknown ones", () => {
    for (const category of contactCategories) assert.equal(parsed(contactInput, { name: "Jan", category }).category, category);
    assert.deepEqual(issues(contactInput, { name: "Jan", category: "boss" }), ["category:invalid_value"]);
  });

  test("limits name and company to 120, phones to 40, address and website to 300, notes to 5000 characters", () => {
    assert.deepEqual(issues(contactInput, { name: chars(120), company: chars(120), phone: chars(40), phone2: chars(40), address: chars(300), website: chars(300), notes: chars(5000) }), []);
    assert.deepEqual(issues(contactInput, { name: chars(121), company: chars(121), phone: chars(41), phone2: chars(41), address: chars(301), website: chars(301), notes: chars(5001) }), [
      "name:too_big",
      "company:too_big",
      "phone:too_big",
      "phone2:too_big",
      "address:too_big",
      "website:too_big",
      "notes:too_big",
    ]);
    assert.deepEqual(issues(contactInput, {}), ["name:invalid_type"]);
  });
});
