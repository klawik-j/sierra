import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { convertYield, cropAreaHa, cropPlans, ecoDiversity, fieldHints, gaec7, gaecCrop, hintLevel, plannedYieldInput, rotationCopyInput, rotationFillInput, summarizePlans, type AreaCrop, type CropCode, type PlanCrop, type PlanYield, type RotationField } from "../src/index";
import { issues, parsed } from "./helpers";

let n = 0;
const crop = (fieldId: string, season: number, code: CropCode, over: Partial<PlanCrop> = {}): PlanCrop => ({ id: `c${++n}`, fieldId, season, crop: code, name: null, role: "main", areaHa: null, plannedYield: null, plannedUnit: "t", ...over });
const harvest = (fieldId: string, season: number, quantity: number, over: Partial<PlanYield> = {}): PlanYield => ({ fieldId, cropId: null, season, areaHa: 10, quantity, unit: "t", output: "main", ...over });
const arable = (fieldId: string, areaHa: number | null = 10, type = "arable"): RotationField => ({ fieldId, type, areaHa });
/** One field's main crops, oldest season first. */
const history = (fieldId: string, from: number, codes: CropCode[]): AreaCrop[] => codes.map((code, i) => crop(fieldId, from + i, code));
const kinds = (field: RotationField, crops: AreaCrop[]) => fieldHints(field, crops).map((h) => `${h.season}:${h.kind}`);

describe("rotation inputs", () => {
  test("fill sets one crop on several fields of a season", () => {
    assert.deepEqual(parsed(rotationFillInput, { season: 2027, fieldIds: ["a", "b"], crop: "winter_wheat" }), { season: 2027, fieldIds: ["a", "b"], crop: "winter_wheat", name: null, variety: null, role: "main", plannedYield: null, plannedUnit: "t" });
    assert.deepEqual(issues(rotationFillInput, { season: 2027, fieldIds: [], crop: "oats" }), ["fieldIds:too_small"]);
    assert.deepEqual(issues(rotationFillInput, { season: 2027, fieldIds: ["a"], crop: "other" }), ["name:custom"]);
    assert.deepEqual(issues(rotationFillInput, { season: 2027, fieldIds: ["a"], crop: "oats", plannedYield: -1 }), ["plannedYield:too_small"]);
  });

  test("copy goes to another season, for chosen fields or all", () => {
    assert.equal(parsed(rotationCopyInput, { from: 2026, to: 2027 }).fieldIds, null);
    assert.deepEqual(parsed(rotationCopyInput, { from: 2026, to: 2027, fieldIds: ["a"] }).fieldIds, ["a"]);
    assert.deepEqual(issues(rotationCopyInput, { from: 2027, to: 2027 }), ["to:custom"]);
  });

  test("one planned yield for a crop; empty clears it", () => {
    assert.equal(parsed(plannedYieldInput, { season: 2027, crop: "winter_wheat" }).plannedYield, null);
    assert.deepEqual(issues(plannedYieldInput, { season: 2027, crop: "other", plannedYield: 3 }), ["name:custom"]);
  });
});

describe("planned and actual yield", () => {
  test("units convert by weight; pieces do not", () => {
    assert.equal(convertYield(8, "t", "dt"), 80);
    assert.equal(convertYield(850, "kg", "t"), 0.85);
    assert.equal(convertYield(5, "pcs", "t"), null);
    assert.equal(convertYield(5, "pcs", "pcs"), 5);
  });

  test("a crop's area is its own, else what its siblings leave of the field", () => {
    const a = crop("f", 2027, "winter_wheat", { areaHa: 4 });
    const b = crop("f", 2027, "oats");
    const catchCrop = crop("f", 2027, "catch_crop", { role: "catch" });
    assert.equal(cropAreaHa(a, [a, b, catchCrop], 10), 4);
    assert.equal(cropAreaHa(b, [a, b, catchCrop], 10), 6);
    assert.equal(cropAreaHa(catchCrop, [a, b, catchCrop], 10), 10, "a catch crop covers the field by itself");
    assert.equal(cropAreaHa(b, [a, b], null), null);
  });

  test("planned total = per hectare × area; actual per hectare on the harvested area, in the plan's unit", () => {
    const wheat = crop("north", 2027, "winter_wheat", { plannedYield: 8 });
    const [plan] = cropPlans([wheat], [harvest("north", 2027, 30, { cropId: wheat.id, areaHa: 4 }), harvest("north", 2027, 120, { cropId: wheat.id, unit: "dt", areaHa: 2 }), harvest("north", 2027, 9, { cropId: wheat.id, output: "straw" })], () => 10);
    assert.equal(plan!.plannedTotal, 80);
    assert.equal(plan!.actualTotal, 42);
    assert.equal(plan!.harvestedHa, 6);
    assert.equal(plan!.actualPerHa, 7);
    assert.equal(plan!.ratio, 7 / 8);
  });

  test("a yield without a crop counts for the field's only main crop; pieces against tonnes are left out", () => {
    const beet = crop("south", 2027, "sugar_beet", { plannedYield: 600, plannedUnit: "dt" });
    const cover = crop("south", 2027, "catch_crop", { role: "catch" });
    const [plan] = cropPlans([beet, cover], [harvest("south", 2027, 50), harvest("south", 2027, 3, { unit: "pcs" })], () => 1);
    assert.equal(plan!.actualTotal, 500, "50 t in decitonnes");
    assert.equal(plan!.unconverted, 1);
    const [none] = cropPlans([crop("east", 2027, "oats")], [], () => 5);
    assert.deepEqual([none!.plannedTotal, none!.actualTotal, none!.ratio], [null, null, null]);
  });

  test("per crop: hectares with a plan, totals in one unit, biggest first", () => {
    const a = crop("a", 2027, "winter_wheat", { plannedYield: 8 });
    const b = crop("b", 2027, "winter_wheat", { plannedYield: 70, plannedUnit: "dt" });
    const c = crop("c", 2027, "winter_wheat");
    const d = crop("d", 2027, "oats", { plannedYield: 5 });
    const areas: Record<string, number> = { a: 10, b: 5, c: 5, d: 2 };
    const plans = cropPlans([a, b, c, d], [harvest("a", 2027, 85, { cropId: a.id }), harvest("c", 2027, 40, { cropId: c.id, areaHa: 5 })], (id) => areas[id]!);
    const [wheat, oats] = summarizePlans(plans);
    assert.equal(wheat!.crop, "winter_wheat");
    assert.deepEqual([wheat!.fields, wheat!.areaHa, wheat!.plannedHa, wheat!.plannedTotal, wheat!.unit], [3, 20, 15, 115, "t"]);
    assert.deepEqual([wheat!.actualTotal, wheat!.harvestedHa], [125, 15]);
    assert.ok(Math.abs(wheat!.ratio! - 125 / 15 / (115 / 15)) < 1e-9);
    assert.equal(oats!.actualTotal, null);
  });
});

describe("rotation hints on a field", () => {
  test("rapeseed back within three seasons is flagged with the season it last grew", () => {
    const f = arable("f");
    const crops = history("f", 2022, ["winter_rapeseed", "winter_wheat", "spring_barley", "winter_rapeseed"]);
    assert.deepEqual(fieldHints(f, crops), [{ kind: "break", fieldId: "f", season: 2025, crop: "winter_rapeseed", name: null, previous: 2022, minBreak: 3 }]);
    assert.deepEqual(kinds(f, history("f", 2021, ["winter_rapeseed", "winter_wheat", "spring_barley", "oats", "spring_rapeseed"])), [], "three seasons between is enough, spring and winter forms are one group");
  });

  test("lupin needs four seasons; sugar beet after rapeseed is flagged", () => {
    assert.deepEqual(kinds(arable("f"), history("f", 2020, ["lupin", "oats", "winter_rye", "winter_triticale", "lupin"])), ["2024:break"]);
    assert.deepEqual(kinds(arable("f"), history("f", 2025, ["winter_rapeseed", "sugar_beet"])), ["2026:beet_after_rapeseed"]);
  });

  test("a perennial stand is one stand, judged when it starts", () => {
    assert.deepEqual(kinds(arable("f"), history("f", 2020, ["alfalfa", "alfalfa", "alfalfa", "winter_wheat", "alfalfa"])), ["2024:break"]);
    assert.deepEqual(kinds(arable("f"), history("f", 2020, ["grass", "grass", "grass", "grass", "grass"])), []);
  });

  test("the same cereal again is worth a look; four seasons from 2023 breaks GAEC 7 on arable land", () => {
    const crops = history("f", 2023, ["winter_wheat", "winter_wheat", "winter_wheat", "winter_wheat"]);
    const hints = fieldHints(arable("f"), crops);
    assert.deepEqual(
      hints.map((h) => `${h.season}:${h.kind}:${hintLevel(h)}`),
      ["2024:repeat:info", "2025:repeat:info", "2026:gaec_repeat:warn"],
    );
    assert.deepEqual(kinds(arable("f"), history("f", 2020, ["winter_wheat", "winter_wheat", "winter_wheat", "winter_wheat"])), ["2021:repeat", "2022:repeat", "2023:repeat"], "seasons before 2023 do not count for GAEC 7");
    assert.deepEqual(kinds(arable("m", 10, "meadow"), history("m", 2023, ["winter_wheat", "winter_wheat", "winter_wheat", "winter_wheat"])), ["2024:repeat", "2025:repeat", "2026:repeat"], "only arable land counts for GAEC 7");
    assert.deepEqual(kinds(arable("f"), [...crops, crop("f", 2025, "catch_crop", { role: "catch" })]), ["2024:repeat", "2025:repeat", "2026:repeat"], "a catch crop makes the area count as rotated");
  });

  test("winter and spring wheat are one plant but two GAEC crops", () => {
    assert.deepEqual(kinds(arable("f"), history("f", 2025, ["winter_wheat", "spring_wheat"])), ["2026:repeat"]);
    assert.notEqual(gaecCrop({ crop: "winter_wheat", name: null }), gaecCrop({ crop: "spring_wheat", name: null }));
    assert.equal(gaecCrop({ crop: "grain_maize", name: null }), gaecCrop({ crop: "silage_maize", name: null }));
    assert.equal(gaecCrop({ crop: "other", name: " Facelia " }), "other:facelia");
  });
});

describe("GAEC 7 and the eco-scheme on the farm's arable land", () => {
  const fields = [arable("a", 20), arable("b", 10), arable("c", 5), arable("m", 30, "meadow")];

  test("the rotation test: 40% with another main crop than the season before", () => {
    const crops = [...history("a", 2025, ["winter_wheat", "winter_rapeseed"]), ...history("b", 2025, ["winter_wheat", "winter_wheat"]), ...history("c", 2025, ["oats", "oats"])];
    const r = gaec7(fields, crops, 2026);
    assert.equal(r.exempt, null);
    assert.equal(r.arableHa, 35);
    assert.deepEqual([r.rotation.changedHa, r.rotation.comparedHa, r.rotation.changedOk, r.rotation.ok, r.ok], [20, 35, true, true, true]);
    const flat = gaec7(fields, [...history("a", 2025, ["winter_wheat", "winter_wheat"]), ...history("b", 2025, ["oats", "winter_rapeseed"]), ...history("c", 2025, ["oats", "oats"])], 2026);
    assert.equal(flat.rotation.changedOk, false, "10 of 35 ha changed");
    assert.deepEqual([flat.diversification.crops, flat.diversification.minCrops, flat.diversification.ok, flat.ok], [3, 3, true, true], "the diversification test saves it");
  });

  test("diversification thresholds by arable area; one crop on 30+ ha fails both", () => {
    const mono = gaec7(fields, [...history("a", 2025, ["winter_wheat", "winter_wheat"]), ...history("b", 2025, ["winter_wheat", "winter_wheat"]), ...history("c", 2025, ["winter_wheat", "winter_wheat"])], 2026);
    assert.deepEqual([mono.rotation.ok, mono.diversification.crops, mono.diversification.mainShare, mono.ok], [false, 1, 1, false]);
    const mid = gaec7([arable("a", 15), arable("b", 5)], [...history("a", 2025, ["winter_wheat", "winter_wheat"]), ...history("b", 2025, ["oats", "winter_rapeseed"])], 2026);
    assert.deepEqual([mid.diversification.minCrops, mid.diversification.maxTwoShare, mid.diversification.mainShare, mid.diversification.ok], [2, null, 0.75, true]);
  });

  test("exemptions: small farms, mostly legumes, grass or fallow, mostly grassland; unknown land is left out", () => {
    assert.equal(gaec7([arable("a", 10)], history("a", 2026, ["winter_wheat"]), 2026).exempt, "small");
    const legumes = [...history("a", 2026, ["peas"]), ...history("b", 2026, ["grass"]), ...history("c", 2026, ["winter_wheat"])];
    assert.equal(gaec7([arable("a", 20), arable("b", 10), arable("c", 5)], legumes, 2026).exempt, "grass_legumes_fallow");
    assert.equal(gaec7([arable("a", 12), arable("m", 40, "pasture")], history("a", 2026, ["winter_wheat"]), 2026).exempt, "grassland");
    const partial = gaec7(fields, history("a", 2026, ["winter_wheat"]), 2026);
    assert.deepEqual([partial.knownHa, partial.unknownHa], [20, 15]);
  });

  test("the eco-scheme practice: three crops, shares and soil-improving crops", () => {
    const good = [...history("a", 2026, ["winter_wheat"]), ...history("b", 2026, ["peas"]), ...history("c", 2026, ["winter_rapeseed"])];
    const eco = ecoDiversity([arable("a", 10), arable("b", 5), arable("c", 5)], good, 2026);
    assert.equal(eco.ok, true);
    assert.deepEqual(
      eco.checks.map((c) => [c.check, c.ok]),
      [
        ["crops", true],
        ["main", true],
        ["small", true],
        ["soilImproving", true],
        ["cereals", true],
        ["soilDepleting", true],
        ["fallow", true],
      ],
    );
    const bad = ecoDiversity([arable("a", 14), arable("b", 3), arable("c", 3)], [...history("a", 2026, ["winter_wheat"]), ...history("b", 2026, ["sugar_beet"]), ...history("c", 2026, ["fallow"])], 2026);
    assert.deepEqual(
      bad.checks.filter((c) => !c.ok).map((c) => c.check),
      ["main", "soilImproving", "cereals", "fallow"],
    );
    assert.equal(ecoDiversity(fields, [], 2026).ok, false);
  });
});
