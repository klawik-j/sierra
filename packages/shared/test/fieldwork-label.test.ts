import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cropCodes, cropEppoCodes, cropRegisterNames, highestDose, labelCheck, usesForCrop, type RegisterEntryDto, type RegisterUseDto } from "../src/index";

const use = (crops: string, maxDose: number | null, doseUnit: RegisterUseDto["doseUnit"] = "l"): RegisterUseDto => ({ crops, maxDose, doseUnit: maxDose === null ? null : doseUnit, pests: null, dose: null, timing: null, method: null, group: 1, minorUse: false, combined: null });

/** 3C-750 as the register of November 2026 has it. */
const entry: RegisterEntryDto = {
  id: "d0578987",
  name: "3C-750",
  registrationNo: "R-16/2024 h.r.",
  kind: "Regulator wzrostu",
  holder: "Nufarm",
  substances: "chlorek chlormekwatu - 750 g",
  authorisedUntil: "2028-02-28",
  saleUntil: "2028-02-28",
  useUntil: "2028-02-28",
  withdrawnOn: null,
  unit: "l",
  labelUrl: null,
  uses: [use("pszenica ozima", 2), use("pszenica jara", 1.2), use("pszenżyto ozime", 2), use("żyto ozime", 2), use("owies", 1.5), use("rzepak ozimy", 0.75)],
};

describe("EPPO codes", () => {
  test("every crop of the list has one, except a catch crop and an own crop", () => {
    for (const crop of cropCodes) assert.equal(cropEppoCodes[crop] === null, crop === "catch_crop" || crop === "other", crop);
    assert.equal(cropEppoCodes.winter_wheat, "TRZAW");
    assert.equal(cropEppoCodes.spring_barley, "HORVS");
  });
});

describe("the register's crops", () => {
  test("winter and spring forms are told apart; a name without a form covers both", () => {
    const uses = [use("pszenica ozima, pszenżyto ozime", 1), use("pszenica jara", 1), use("Jęczmień", 1), use("zboża ozime", 1)];
    assert.deepEqual(usesForCrop(uses, "winter_wheat")!.map((u) => u.crops), ["pszenica ozima, pszenżyto ozime", "zboża ozime"]);
    assert.deepEqual(usesForCrop(uses, "spring_wheat")!.map((u) => u.crops), ["pszenica jara"]);
    assert.deepEqual(usesForCrop(uses, "spring_barley")!.map((u) => u.crops), ["Jęczmień"]);
    assert.deepEqual(usesForCrop(uses, "winter_triticale")!.map((u) => u.crops), ["pszenica ozima, pszenżyto ozime", "zboża ozime"]);
    assert.deepEqual(usesForCrop(uses, "potatoes"), []);
  });

  test("a crop the register does not name cannot be checked", () => {
    assert.equal(usesForCrop([use("ziemniak", 1)], "catch_crop"), null);
    assert.equal(usesForCrop([use("ziemniak", 1)], "other"), null);
    for (const crop of cropCodes) assert.equal(cropRegisterNames[crop].length === 0, crop === "catch_crop" || crop === "other", crop);
  });
});

describe("label checks", () => {
  const day = "2026-12-04";
  test("a dose within the label on an authorised crop raises nothing", () => {
    assert.deepEqual(labelCheck(entry, { day, crops: ["winter_wheat"], dose: 2, unit: "l" }), []);
    assert.deepEqual(labelCheck(entry, { day, crops: ["winter_wheat"], dose: 1500, unit: "ml" }), []);
    assert.deepEqual(labelCheck(entry, { day, crops: ["winter_wheat"], dose: null, unit: "l" }), []);
  });

  test("a dose above the crop's maximum", () => {
    assert.deepEqual(labelCheck(entry, { day, crops: ["spring_wheat"], dose: 1.5, unit: "l" }), [{ kind: "dose", crop: "spring_wheat", max: 1.2, unit: "l" }]);
    assert.deepEqual(labelCheck(entry, { day, crops: ["winter_rapeseed", "winter_wheat"], dose: 1, unit: "l" }), [{ kind: "dose", crop: "winter_rapeseed", max: 0.75, unit: "l" }]);
  });

  test("a crop the label does not cover, and a dose above anything on the label", () => {
    assert.deepEqual(labelCheck(entry, { day, crops: ["potatoes"], dose: 1, unit: "l" }), [{ kind: "crop", crop: "potatoes" }]);
    assert.deepEqual(labelCheck(entry, { day, crops: ["potatoes"], dose: 3, unit: "l" }), [
      { kind: "crop", crop: "potatoes" },
      { kind: "dose", crop: null, max: 2, unit: "l" },
    ]);
    assert.deepEqual(labelCheck(entry, { day, crops: ["catch_crop"], dose: 9, unit: "l" }), [], "a crop the register cannot name is not checked");
  });

  test("a dose is not checked when a use of the crop gives none, or the units do not convert", () => {
    const unclear = { ...entry, uses: [use("pszenica ozima", 1), use("pszenica ozima", null)] };
    assert.deepEqual(labelCheck(unclear, { day, crops: ["winter_wheat"], dose: 5, unit: "l" }), []);
    assert.deepEqual(labelCheck(entry, { day, crops: ["winter_wheat"], dose: 5, unit: "kg" }), []);
    assert.equal(highestDose([use("a", 1, "l"), use("b", 30, "g")]), null);
    assert.deepEqual(highestDose([use("a", 1, "l"), use("b", 1500, "ml")]), { max: 1500, unit: "ml" });
    assert.equal(highestDose([]), null);
  });

  test("past the dates on the treatment's day", () => {
    const old = { ...entry, authorisedUntil: "2025-11-15", saleUntil: "2026-05-15", useUntil: "2027-05-15" };
    assert.deepEqual(labelCheck(old, { day, crops: [], dose: 1, unit: "l" }), [{ kind: "ending", status: "use_up", until: "2027-05-15" }]);
    assert.deepEqual(labelCheck(old, { day: "2026-01-10", crops: [], dose: 1, unit: "l" }), [{ kind: "ending", status: "sale_off", until: "2027-05-15" }]);
    assert.deepEqual(labelCheck(old, { day: "2027-06-01", crops: [], dose: 1, unit: "l" }), [{ kind: "status", status: "expired", until: "2027-05-15" }]);
    assert.deepEqual(labelCheck({ ...entry, withdrawnOn: "2026-12-31" }, { day: "2027-01-02", crops: [], dose: 1, unit: "l" }), [{ kind: "status", status: "withdrawn", until: "2026-12-31" }]);
  });
});
