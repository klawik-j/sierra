import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { LpisParcelDto, LpisPreviewDto, LpisPreviewParcelDto } from "@sierra/shared";
import { areaDifference, changeChoice, choiceProblem, cropMismatch, declaredOn, fieldOptions, importInput, importSummary, initialChoices, mainCrops, seasonsOf } from "../src/features/lpis/plan";

const square: LpisPreviewParcelDto["geometry"] = { type: "Polygon", coordinates: [[[17.6, 52.53], [17.61, 52.53], [17.61, 52.54], [17.6, 52.53]]] };

const parcel = (over: Partial<LpisPreviewParcelDto>): LpisPreviewParcelDto => ({
  designation: "A",
  cropName: "pszenica zwyczajna ozima",
  cropCode: null,
  crop: "winter_wheat",
  declaredAreaHa: 5.47,
  geometry: square,
  areaHa: 5.48,
  problem: null,
  payments: [],
  ecoSchemes: [],
  overlaps: [],
  suggested: { action: "create" },
  status: "new",
  changes: [],
  before: null,
  ...over,
});

const preview: Pick<LpisPreviewDto, "parcels" | "removed"> = {
  parcels: [
    parcel({ designation: "A", suggested: { action: "field", fieldId: "road" }, overlaps: [{ fieldId: "road", overlapHa: 5.47, shareOfParcel: 1, shareOfField: 0.91 }] }),
    parcel({ designation: "B", cropName: "rzepak ozimy", crop: "winter_rapeseed" }),
    parcel({ designation: "C", cropName: "Sad", crop: null, suggested: { action: "skip" }, status: "skipped" }),
    parcel({ designation: "D", cropName: null, crop: null, geometry: null, areaHa: null, suggested: { action: "skip" } }),
  ],
  removed: [{ id: "x", season: 2026, designation: "E", cropName: null, cropCode: null, crop: null, declaredAreaHa: 1, geometry: null, areaHa: null, fieldId: "road", payments: [], ecoSchemes: [], importedAt: "" }],
};

describe("the import screen's choices", () => {
  const crops = [
    { fieldId: "meadow", season: 2026, role: "main" as const, crop: "grass" as const },
    { fieldId: "meadow", season: 2026, role: "catch" as const, crop: "catch_crop" as const },
    { fieldId: "road", season: 2025, role: "main" as const, crop: "oats" as const },
  ];
  const main = mainCrops(crops, 2026);

  test("main crops of the season only", () => {
    assert.deepEqual([...main], [["meadow", ["grass"]]]);
  });

  test("start from the server's suggestion, the crop read from the declared one, and set it wherever the field has none", () => {
    const c = initialChoices(preview, main);
    assert.deepEqual(c.A, { action: "field", fieldId: "road", name: "A – pszenica zwyczajna ozima", crop: "winter_wheat", setCrop: true });
    assert.deepEqual(c.B, { action: "create", fieldId: null, name: "B – rzepak ozimy", crop: "winter_rapeseed", setCrop: true });
    assert.deepEqual([c.C!.action, c.C!.setCrop], ["skip", false]);
    assert.deepEqual([c.D!.action, c.D!.name], ["skip", "D"]);
  });

  test("a field that already has a crop keeps it; picking another field or a crop turns the setting on again", () => {
    const c = initialChoices(preview, main);
    const onMeadow = changeChoice(preview.parcels[0]!, c.A!, { fieldId: "meadow" }, main);
    assert.equal(onMeadow.setCrop, false, "the meadow has grass");
    const back = changeChoice(preview.parcels[0]!, onMeadow, { fieldId: "road" }, main);
    assert.equal(back.setCrop, true);
    const off = changeChoice(preview.parcels[0]!, back, { setCrop: false }, main);
    assert.equal(off.setCrop, false);
    assert.equal(changeChoice(preview.parcels[0]!, off, { name: "x" }, main).setCrop, false, "an unrelated change keeps the farmer's choice");
    const skipped = changeChoice(preview.parcels[0]!, back, { action: "skip" }, main);
    assert.equal(skipped.setCrop, false);
    // A parcel without any declared crop: nothing to set until the farmer picks one.
    const none = changeChoice(preview.parcels[3]!, c.D!, { action: "field", fieldId: "road" }, main);
    assert.equal(none.setCrop, false);
    assert.equal(changeChoice(preview.parcels[3]!, none, { crop: "oats" }, main).setCrop, true);
  });

  test("what stops the import: no field picked, no name, no outline to make a field of", () => {
    const c = initialChoices(preview, main);
    assert.equal(choiceProblem(preview.parcels[0]!, c.A!), null);
    assert.equal(choiceProblem(preview.parcels[0]!, { ...c.A!, fieldId: null }), "pickField");
    assert.equal(choiceProblem(preview.parcels[1]!, { ...c.B!, name: "  " }), "name");
    assert.equal(choiceProblem(preview.parcels[3]!, { ...c.D!, action: "create" }), "noOutline");
    assert.equal(choiceProblem(parcel({ problem: "boundary_self_intersects" }), { ...c.B!, action: "create" }), "noOutline");
  });

  test("the request and the summary", () => {
    const c = initialChoices(preview, main);
    c.B = { ...c.B!, name: "  Rzepak za drogą " };
    assert.deepEqual(importInput(2026, preview, c), {
      season: 2026,
      decisions: [
        { designation: "A", action: "field", fieldId: "road", name: null, crop: "winter_wheat", setCrop: true },
        { designation: "B", action: "create", fieldId: null, name: "Rzepak za drogą", crop: "winter_rapeseed", setCrop: true },
        { designation: "C", action: "skip", fieldId: null, name: null, crop: null, setCrop: false },
        { designation: "D", action: "skip", fieldId: null, name: null, crop: null, setCrop: false },
      ],
    });
    assert.deepEqual(importSummary(preview, c), { link: 1, create: 1, skip: 2, remove: 1, crops: 2, problems: 0 });
    assert.equal(importSummary(preview, { ...c, A: { ...c.A!, fieldId: null } }).problems, 1);
  });

  test("the fields the parcel lies on come first in the list to link to", () => {
    const fields = [
      { id: "meadow", name: "Łąka" },
      { id: "road", name: "Przy drodze" },
      { id: "barn", name: "Za stodołą" },
    ];
    assert.deepEqual(
      fieldOptions(preview.parcels[0]!, fields).map((f) => [f.id, f.share]),
      [
        ["road", 1],
        ["meadow", null],
        ["barn", null],
      ],
    );
  });
});

describe("declared against Sierra", () => {
  const p = (over: Partial<LpisParcelDto>): LpisParcelDto => ({ id: "1", season: 2026, designation: "A", cropName: null, cropCode: null, crop: null, declaredAreaHa: 1, geometry: null, areaHa: null, fieldId: "f", payments: [], ecoSchemes: [], importedAt: "", ...over });
  const list = [p({ id: "1", designation: "A", declaredAreaHa: 2.5, crop: "winter_wheat" }), p({ id: "2", designation: "C", declaredAreaHa: 1.25, crop: "winter_wheat" }), p({ id: "3", season: 2025, designation: "A", declaredAreaHa: 3.5 }), p({ id: "4", fieldId: "g", designation: "B" })];

  test("a field's parcels of a season added up", () => {
    assert.deepEqual(declaredOn(list, "f", 2026), { parcels: [list[0], list[1]], designations: ["A", "C"], declaredHa: 3.75, crops: ["winter_wheat"] });
    assert.equal(declaredOn(list, "f", 2024), null);
    assert.equal(declaredOn([p({ declaredAreaHa: null })], "f", 2026)!.declaredHa, null, "unknown when a parcel has no declared area");
    assert.deepEqual(seasonsOf(list), [2026, 2025]);
  });

  test("the difference in hectares and as a share of the declared area", () => {
    assert.deepEqual(areaDifference(3.75, 4), { diffHa: 0.25, share: 0.25 / 3.75 });
    assert.deepEqual(areaDifference(5.47, 5.47), { diffHa: 0, share: 0 });
    assert.equal(areaDifference(null, 4), null);
    assert.equal(areaDifference(3, null), null);
  });

  test("a crop mismatch only when both sides know the crop", () => {
    assert.equal(cropMismatch("winter_wheat", ["spring_wheat"]), true);
    assert.equal(cropMismatch("winter_wheat", ["winter_wheat", "oats"]), false);
    assert.equal(cropMismatch("winter_wheat", []), false);
    assert.equal(cropMismatch("winter_wheat", undefined), false);
    assert.equal(cropMismatch(null, ["oats"]), false);
    assert.equal(cropMismatch("other", ["oats"]), false);
  });
});
