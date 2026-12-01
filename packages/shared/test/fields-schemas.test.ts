import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PARCEL_TERYT_PATTERN, parcelPointInput, parcelSearchInput, parcelTerytInput } from "../src/features/fields/schemas";
import { chars, issues, parsed } from "./helpers";

describe("parcel inputs", () => {
  test("parcel identifiers as ULDK writes them, with or without a map sheet", () => {
    for (const teryt of ["022602_1.0003.59", "300303_2.0027.96/10", "160910_5.0149.AR_3.833/185", "146505_8.0116.5"]) {
      assert.ok(PARCEL_TERYT_PATTERN.test(teryt), teryt);
      assert.equal(parsed(parcelTerytInput, { teryt: ` ${teryt} ` }).teryt, teryt);
    }
    // Anything that could change the request sent to ULDK is refused before it gets there.
    for (const teryt of ["", "64", "Goślinowo 64", "300303_2.0006", "300303_2.0006.64|x", "300303_2.0006.64&request=GetParcelByXY", "300303_2.0006.64 65", `300303_2.0006.${chars(31)}`]) {
      assert.deepEqual(issues(parcelTerytInput, { teryt }), ["teryt:invalid_format"], teryt);
    }
  });

  test("a search is a precinct name and a parcel number, or a full identifier alone", () => {
    assert.deepEqual(parsed(parcelSearchInput, { precinct: " Stara Wieś ", number: " 756 " }), { precinct: "Stara Wieś", number: "756" });
    assert.deepEqual(parsed(parcelSearchInput, { precinct: "Wola Mikor.-Zalesna", number: "130/4" }), { precinct: "Wola Mikor.-Zalesna", number: "130/4" });
    assert.deepEqual(parsed(parcelSearchInput, { precinct: "", number: "300303_2.0006.64" }), { precinct: null, number: "300303_2.0006.64" });
    assert.deepEqual(issues(parcelSearchInput, { number: "64" }), ["precinct:custom"], "a bare number needs a precinct");
    assert.deepEqual(issues(parcelSearchInput, { precinct: "Goślinowo", number: "" }), ["number:too_small", "number:invalid_format"]);
  });

  test("search text cannot carry anything ULDK would read as a separator", () => {
    assert.deepEqual(issues(parcelSearchInput, { precinct: "Goślinowo|x", number: "64" }), ["precinct:invalid_format"]);
    assert.ok(issues(parcelSearchInput, { precinct: "Goślinowo\0", number: "64" }).includes("precinct:invalid_format"));
    assert.deepEqual(issues(parcelSearchInput, { precinct: "Goślinowo", number: "64 65" }), ["number:invalid_format"]);
    assert.deepEqual(issues(parcelSearchInput, { precinct: chars(81), number: "64" }), ["precinct:too_big"]);
    assert.deepEqual(issues(parcelSearchInput, { precinct: "Goślinowo", number: chars(61) }), ["number:too_big"]);
  });

  test("a point on the map must be in Poland; query strings are read as numbers", () => {
    assert.deepEqual(parsed(parcelPointInput, { lon: "17.62", lat: "52.57" }), { lon: 17.62, lat: 52.57 });
    assert.deepEqual(issues(parcelPointInput, { lon: "2.35", lat: "48.85" }), ["lon:too_small", "lat:too_small"], "Paris");
    assert.deepEqual(issues(parcelPointInput, { lon: "abc", lat: "52" }), ["lon:invalid_type"]);
  });
});
