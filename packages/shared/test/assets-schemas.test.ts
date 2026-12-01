import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { assetKinds, assetStatuses, meterKinds } from "../src/features/assets/enums";
import { assetContactInput, assetDetailsInput, assetInput, meterReadingInput } from "../src/features/assets/schemas";
import { chars, emptyDetails, issues, parsed } from "./helpers";

describe("asset inputs", () => {
  const asset = { kind: "machine", name: "Ursus", type: "tractor" };

  test("details default to null for everything that is not given", () => {
    assert.deepEqual(parsed(assetDetailsInput, {}), emptyDetails);
    assert.deepEqual(parsed(assetDetailsInput, { make: "", plate: null, year: null, inspectionDue: null, areaM2: undefined }), emptyDetails);
  });

  test("details keep given values and trim text", () => {
    const given = { make: " Ursus ", model: "C-360", year: 1978, plate: " WX 12345 ", vin: "VIN123", inspectionDue: "2027-05-01", insuranceDue: "2027-06-30", serviceDue: "2027-12-31", address: " Field 3 ", areaM2: 120.5, usableAreaHa: 9.6 };
    assert.deepEqual(parsed(assetDetailsInput, given), { ...given, make: "Ursus", plate: "WX 12345", address: "Field 3" });
  });

  test("production year is a whole number from 1900 to 2100", () => {
    for (const year of [1900, 2015, 2100]) assert.equal(parsed(assetDetailsInput, { year }).year, year);
    assert.deepEqual(issues(assetDetailsInput, { year: 1899 }), ["year:too_small"]);
    assert.deepEqual(issues(assetDetailsInput, { year: 2101 }), ["year:too_big"]);
    assert.deepEqual(issues(assetDetailsInput, { year: 2015.5 }), ["year:invalid_type"]);
    assert.deepEqual(issues(assetDetailsInput, { year: "2015" }), ["year:invalid_type"]);
  });

  test("text details have length limits: make and model 80, plate 20, VIN 40, address 300", () => {
    assert.deepEqual(issues(assetDetailsInput, { make: chars(80), model: chars(80), plate: chars(20), vin: chars(40), address: chars(300) }), []);
    assert.deepEqual(issues(assetDetailsInput, { make: chars(81), model: chars(81), plate: chars(21), vin: chars(41), address: chars(301) }), ["make:too_big", "model:too_big", "plate:too_big", "vin:too_big", "address:too_big"]);
  });

  test("deadlines must be written as YYYY-MM-DD", () => {
    for (const bad of ["2027-5-1", "01.05.2027", "2027/05/01", "2027-05-01T10:00:00Z", "tomorrow"]) {
      assert.deepEqual(issues(assetDetailsInput, { inspectionDue: bad, insuranceDue: bad, serviceDue: bad }), ["inspectionDue:invalid_format", "insuranceDue:invalid_format", "serviceDue:invalid_format"], bad);
    }
  });

  test("area is between 0 and 10 000 000 m² and may be fractional", () => {
    for (const areaM2 of [0, 0.5, 1e7]) assert.equal(parsed(assetDetailsInput, { areaM2 }).areaM2, areaM2);
    assert.deepEqual(issues(assetDetailsInput, { areaM2: -0.1 }), ["areaM2:too_small"]);
    assert.deepEqual(issues(assetDetailsInput, { areaM2: 1e7 + 1 }), ["areaM2:too_big"]);
  });

  test("a field's usable area is from 0.01 to 100 000 ha and may be fractional", () => {
    for (const usableAreaHa of [0.01, 4.25, 100000]) assert.equal(parsed(assetDetailsInput, { usableAreaHa }).usableAreaHa, usableAreaHa);
    assert.equal(parsed(assetDetailsInput, { usableAreaHa: null }).usableAreaHa, null);
    assert.deepEqual(issues(assetDetailsInput, { usableAreaHa: 0 }), ["usableAreaHa:too_small"]);
    assert.deepEqual(issues(assetDetailsInput, { usableAreaHa: 100001 }), ["usableAreaHa:too_big"]);
    assert.deepEqual(issues(assetDetailsInput, { usableAreaHa: "4,25" }), ["usableAreaHa:invalid_type"]);
  });

  test("an asset defaults to operational, no parent, no notes and empty details", () => {
    assert.deepEqual(parsed(assetInput, asset), { ...asset, status: "operational", parentId: null, notes: null, details: emptyDetails });
  });

  test("an asset accepts every kind and status, and rejects unknown ones", () => {
    for (const kind of assetKinds) for (const status of assetStatuses) assert.deepEqual(issues(assetInput, { ...asset, kind, status }), []);
    assert.deepEqual(issues(assetInput, { ...asset, kind: "boat", status: "broken" }), ["kind:invalid_value", "status:invalid_value"]);
  });

  test("an asset requires kind, name and type", () => {
    assert.deepEqual(issues(assetInput, {}), ["kind:invalid_value", "name:invalid_type", "type:invalid_type"]);
    assert.deepEqual(issues(assetInput, { ...asset, name: " ", type: "" }), ["name:too_small", "type:too_small"]);
  });

  test("an asset limits name to 120, type to 40 and notes to 5000 characters", () => {
    assert.deepEqual(issues(assetInput, { ...asset, name: chars(120), type: chars(40), notes: chars(5000) }), []);
    assert.deepEqual(issues(assetInput, { ...asset, name: chars(121), type: chars(41), notes: chars(5001) }), ["name:too_big", "type:too_big", "notes:too_big"]);
  });

  test("an asset reports invalid details under the details path", () => {
    assert.deepEqual(issues(assetInput, { ...asset, details: { year: 1800, plate: chars(21) } }), ["details.year:too_small", "details.plate:too_big"]);
  });

  test("an asset keeps its parent and fills in missing details", () => {
    const result = parsed(assetInput, { ...asset, parentId: "a1", details: { year: 2015 } });
    assert.equal(result.parentId, "a1");
    assert.deepEqual(result.details, { ...emptyDetails, year: 2015 });
  });

  test("a meter reading is hours or km, between 0 and 100 000 000, on a YYYY-MM-DD day", () => {
    for (const kind of meterKinds) assert.deepEqual(parsed(meterReadingInput, { kind, value: 0, recordedAt: "2027-01-05" }), { kind, value: 0, recordedAt: "2027-01-05", note: null });
    assert.deepEqual(parsed(meterReadingInput, { kind: "hours", value: 1234.5, recordedAt: "2027-01-05", note: " after service " }).note, "after service");
    assert.deepEqual(issues(meterReadingInput, { kind: "km", value: 1e8, recordedAt: "2027-01-05" }), []);
    assert.deepEqual(issues(meterReadingInput, { kind: "km", value: 1e8 + 1, recordedAt: "2027-01-05" }), ["value:too_big"]);
    assert.deepEqual(issues(meterReadingInput, { kind: "miles", value: -1, recordedAt: "" }), ["kind:invalid_value", "value:too_small", "recordedAt:invalid_format"]);
    assert.deepEqual(issues(meterReadingInput, { kind: "km", value: "12", recordedAt: null }), ["value:invalid_type", "recordedAt:invalid_type"]);
    assert.deepEqual(issues(meterReadingInput, { kind: "km", value: 1, recordedAt: "2027-01-05", note: chars(301) }), ["note:too_big"]);
  });

  test("linking a contact to an asset needs the contact id; the role is optional, up to 80 characters", () => {
    assert.deepEqual(parsed(assetContactInput, { contactId: "c1" }), { contactId: "c1", role: null });
    assert.deepEqual(parsed(assetContactInput, { contactId: "c1", role: " Mechanic " }), { contactId: "c1", role: "Mechanic" });
    assert.deepEqual(issues(assetContactInput, { contactId: "", role: chars(81) }), ["contactId:too_small", "role:too_big"]);
    assert.deepEqual(issues(assetContactInput, { contactId: chars(65) }), ["contactId:too_big"]);
  });
});
