import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { doseInUnit, foldText, parseLabelDose, registerStatusAt, registerUnit, registerUseUntil, registrationKey } from "../src/index";

describe("reading a label's dose", () => {
  test("the maximum for one application, in its unit", () => {
    assert.deepEqual(parseLabelDose("Maksymalna dawka dla jednorazowego zastosowania: 0,8 l/ha"), { maxDose: 0.8, unit: "l" });
    assert.deepEqual(parseLabelDose("Maksymalna/zalecana dawka dla jednorazowego zastosowania: 30 g/ha."), { maxDose: 30, unit: "g" });
    assert.deepEqual(parseLabelDose("Maksymalna dawka dla jednorazowego zastosowania: 0,65 l/ha_x000D_\nZalecana dawka dla jednorazowego zastosowania: 0,33-0,65 l/ha"), { maxDose: 0.65, unit: "l" });
  });

  test("without a maximum, the top of the recommended range; a bare dose is that dose", () => {
    assert.deepEqual(parseLabelDose("Zalecana dawka dla jednorazowego zastosowania: 1,5 – 2,0 l/ha."), { maxDose: 2, unit: "l" });
    assert.deepEqual(parseLabelDose("Maksymalna dawka dla jednorazowego zastosowania: 4,0 /ha.\nZalecana dawka dla jednorazowego zastosowania: 3,0 – 4,0 l/ha."), { maxDose: 4, unit: "l" });
    assert.deepEqual(parseLabelDose("1 l/ha"), { maxDose: 1, unit: "l" });
    assert.deepEqual(parseLabelDose(" 0,75 kg/ha. "), { maxDose: 0.75, unit: "kg" });
  });

  test("variants and values on the lines under a heading give the largest", () => {
    const text = "Maksymalna dawka:\n- odmiany skłonne do wylegania: 2,1 l/ha,\n- odmiany mniej podatne na wyleganie: 1,8 l/ha.";
    assert.deepEqual(parseLabelDose(text), { maxDose: 2.1, unit: "l" });
    assert.deepEqual(parseLabelDose("Maksymalna dawka środka dla jednorazowego zastosowania:\n0,3 l/ha - jednokrotne stosowanie w sezonie\n0,2 l/ha - dwukrotne"), { maxDose: 0.3, unit: "l" });
  });

  test("nothing when the text does not say it plainly", () => {
    assert.equal(parseLabelDose(null), null);
    assert.equal(parseLabelDose("Maksymalna/zalecana dawka dla jednorazowego zastosowania: 35 g/m2"), null, "per square metre");
    assert.equal(parseLabelDose("Maksymalna dawka: 150 ml/100 kg ziarna"), null, "seed treatment");
    assert.equal(parseLabelDose("Zalecane stężenie: 0,1% (100 ml środka w 100 litrach wody)."), null);
    assert.equal(parseLabelDose("Maksymalna/zalecana dawka dla jednorazowego zastosowania:\nLanmos 20 SP 0,2 kg/ha + Slippa 0,2 l/ha."), null, "a tank mix");
    assert.equal(parseLabelDose("A. zabieg doglebowy\n- odmiany: 2,0 l/ha"), null, "a value under no heading");
    assert.equal(parseLabelDose("Maksymalna dawka: 1 l/ha\nlub\nMaksymalna dawka: 500 g/ha"), null, "units that differ");
  });
});

describe("where a register product stands", () => {
  const entry = { authorisedUntil: "2025-11-15", saleUntil: "2026-05-15", useUntil: "2027-05-15", withdrawnOn: null };
  test("authorised, then sold off, then used up, then expired", () => {
    assert.equal(registerStatusAt(entry, "2025-11-15"), "authorised");
    assert.equal(registerStatusAt(entry, "2025-11-16"), "sale_off");
    assert.equal(registerStatusAt(entry, "2026-05-15"), "sale_off");
    assert.equal(registerStatusAt(entry, "2026-05-16"), "use_up");
    assert.equal(registerStatusAt(entry, "2027-05-15"), "use_up");
    assert.equal(registerStatusAt(entry, "2027-05-16"), "expired");
    assert.equal(registerUseUntil(entry), "2027-05-15");
  });

  test("withdrawn from the day it left the register; no end date means authorised", () => {
    assert.equal(registerStatusAt({ ...entry, withdrawnOn: "2026-12-31" }, "2026-12-30"), "use_up");
    assert.equal(registerStatusAt({ ...entry, withdrawnOn: "2026-12-31" }, "2026-12-31"), "withdrawn");
    assert.equal(registerStatusAt({ authorisedUntil: null, saleUntil: null, useUntil: null, withdrawnOn: null }, "2030-01-01"), "authorised");
    assert.equal(registerUseUntil({ authorisedUntil: "2028-02-28", saleUntil: null, useUntil: null }), "2028-02-28");
  });
});

describe("register helpers", () => {
  test("text folds to lower case without Polish letters", () => {
    assert.equal(foldText("Żyto OZIME, łubin, CHLORMEKWATU"), "zyto ozime, lubin, chlormekwatu");
  });

  test("doses convert within volume and mass only", () => {
    assert.equal(doseInUnit(500, "ml", "l"), 0.5);
    assert.equal(doseInUnit(0.03, "kg", "g"), 30);
    assert.equal(doseInUnit(0.001, "t", "kg"), 1);
    assert.equal(doseInUnit(1, "l", "kg"), null);
    assert.equal(doseInUnit(1, "su", "kg"), null);
  });

  test("a new product's unit is the one its labels dose in most", () => {
    assert.equal(registerUnit(["g", "g", "kg", null]), "g");
    assert.equal(registerUnit([null]), "l");
    assert.equal(registerUnit([]), "l");
  });

  test("authorisation numbers compare without case, spaces and dots", () => {
    assert.equal(registrationKey("R-16/2024 h.r."), registrationKey(" r-16/2024 HR"));
    assert.notEqual(registrationKey("R-16/2024"), registrationKey("R-16/2024 h.r."));
  });
});
