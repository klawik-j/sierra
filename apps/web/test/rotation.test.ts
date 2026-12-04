import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { rotationHints, type AssetDto, type CropCode, type CropDto, type FieldDto, type YieldDto } from "@sierra/shared";
import { translator } from "../src/core/i18n";
import { cellText, cropsTable, rotationTable } from "../src/features/rotation/exportRotation";
import { buildRows, filterRows, groupRows, leadCrop, NO_CROP, seasonAreas, seasonWindow } from "../src/features/rotation/grid";
import { hintsByCell, hintText, hintTitle, sortHints } from "../src/features/rotation/hints";
import { csv } from "../src/features/records/files";

const t = translator("pl");
const tEn = translator("en");

const asset = (id: string, name: string, type = "arable"): AssetDto => ({ id, kind: "field", parentId: null, name, type, status: "operational", notes: null, details: {} as AssetDto["details"], coverFileId: null, hours: null, km: null, createdAt: "", updatedAt: "" });
const land = (assetId: string, areaHa: number | null): FieldDto => ({ assetId, areaHa }) as FieldDto;
let n = 0;
const crop = (fieldId: string, season: number, code: CropCode, over: Partial<CropDto> = {}): CropDto => ({
  id: `c${++n}`,
  fieldId,
  fieldName: fieldId,
  season,
  crop: code,
  eppoCode: null,
  name: null,
  variety: null,
  role: "main",
  areaHa: null,
  notes: null,
  plannedYield: null,
  plannedUnit: "t",
  recordCount: 0,
  createdAt: `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`,
  ...over,
});

const assets = [asset("n", "Pole 10"), asset("s", "Pole 2"), asset("m", "Łąka", "meadow"), { ...asset("x", "Ciągnik"), kind: "machine" as const }];
const lands = [land("n", 10), land("s", 4.5), land("m", null)];
const crops = [
  crop("n", 2026, "winter_rapeseed", { variety: "Architect" }),
  crop("n", 2027, "catch_crop", { role: "catch", name: null, createdAt: "2026-01-01T00:00:00Z" }),
  crop("n", 2027, "winter_wheat", { plannedYield: 8 }),
  crop("s", 2026, "winter_wheat", { areaHa: 2.5 }),
  crop("s", 2026, "oats"),
  crop("m", 2027, "grass"),
  crop("gone", 2027, "oats"),
];

describe("the rotation grid", () => {
  test("three seasons back and two ahead", () => {
    assert.deepEqual(seasonWindow(2027), [2024, 2025, 2026, 2027, 2028, 2029]);
  });

  test("a row per live field in name order, crops by season, main crops first", () => {
    const rows = buildRows(assets, lands, crops, "pl");
    assert.deepEqual(
      rows.map((r) => [r.name, r.areaHa]),
      [
        ["Łąka", null],
        ["Pole 2", 4.5],
        ["Pole 10", 10],
      ],
    );
    const north = rows.find((r) => r.fieldId === "n")!;
    assert.deepEqual(
      north.cells.get(2027)!.map((c) => c.crop),
      ["winter_wheat", "catch_crop"],
    );
    assert.equal(leadCrop(north, 2027)!.crop, "winter_wheat");
    assert.equal(leadCrop(north, 2025), null);
  });

  test("filters by type and by crop or no crop in a season", () => {
    const rows = buildRows(assets, lands, crops, "pl");
    assert.deepEqual(
      filterRows(rows, 2027, { type: "arable", crop: "" }).map((r) => r.fieldId),
      ["s", "n"],
    );
    assert.deepEqual(
      filterRows(rows, 2027, { type: "", crop: "winter_wheat" }).map((r) => r.fieldId),
      ["n"],
    );
    assert.deepEqual(
      filterRows(rows, 2027, { type: "", crop: NO_CROP }).map((r) => r.fieldId),
      ["s"],
    );
  });

  test("hectares per main crop of a season, a split field counted by its parts, then fields without a crop", () => {
    const rows = buildRows(assets, lands, crops, "pl");
    const areas = seasonAreas(rows, 2026, t);
    assert.deepEqual(
      areas.map((a) => [a.label, a.areaHa, a.fields]),
      [
        ["Rzepak ozimy", 10, 1],
        ["Pszenica ozima", 2.5, 1],
        ["Owies", 2, 1],
        ["Bez uprawy", 0, 1],
      ],
    );
    assert.deepEqual(
      groupRows(rows, 2027, t).map((g) => [g.area.label, g.rows.map((r) => r.fieldId)]),
      [
        ["Pszenica ozima", ["n"]],
        ["Trawy", ["m"]],
        ["Bez uprawy", ["s"]],
      ],
    );
  });
});

describe("the rotation export", () => {
  const rows = buildRows(assets, lands, crops, "pl");

  test("a cell lists its crops with variety, part area and catch crops", () => {
    assert.equal(cellText(t, rows.find((r) => r.fieldId === "n")!.cells.get(2026)!, "pl"), "Rzepak ozimy (Architect)");
    assert.equal(cellText(t, rows.find((r) => r.fieldId === "n")!.cells.get(2027)!, "pl"), "Pszenica ozima; międzyplon: Międzyplon");
    assert.equal(cellText(t, rows.find((r) => r.fieldId === "s")!.cells.get(2026)!, "pl"), "Pszenica ozima 2,5 ha; Owies");
  });

  test("the grid: a row per field, a column per season, in the user's language", () => {
    const table = rotationTable(tEn, "en", rows, [2026, 2027]);
    assert.deepEqual(table.header, ["Field", "Type", "Field area (ha)", "Harvest 2026", "Harvest 2027"]);
    assert.deepEqual(table.rows[1], ["Pole 2", "Arable land", 4.5, "Winter wheat 2.5 ha; Oats", null]);
    const text = csv(rotationTable(t, "pl", rows, [2026]), "pl");
    assert.ok(text.includes('"Pole 2";"Grunt orny";4,5;"Pszenica ozima 2,5 ha; Owies"'), text);
  });

  test("the crop list: one line per crop with planned and harvested yield", () => {
    const yields = [{ fieldId: "n", cropId: rows.find((r) => r.fieldId === "n")!.cells.get(2027)![0]!.id, season: 2027, areaHa: 10, quantity: 75, unit: "t", output: "main" } as YieldDto];
    const table = cropsTable(t, rows, [2027], yields);
    const wheat = table.rows.find((r) => r[2] === "Pszenica ozima")!;
    assert.deepEqual(wheat, [2027, "n", "Pszenica ozima", "Uprawa główna", null, 10, "t", 8, 80, 75, 7.5]);
    assert.equal(table.header.length, wheat.length);
  });
});

describe("rotation hints in words", () => {
  test("each kind has a title and an explanation, warnings first", () => {
    const fields = [{ fieldId: "f", type: "arable", areaHa: 20 }];
    const list = [crop("f", 2024, "winter_rapeseed"), crop("f", 2025, "sugar_beet"), crop("f", 2026, "winter_rapeseed"), crop("f", 2027, "winter_wheat"), crop("f", 2028, "winter_wheat")];
    const hints = sortHints(rotationHints(fields, list), () => "Pole");
    assert.deepEqual(
      hints.map((h) => hintTitle(t, h)),
      ["Burak cukrowy po rzepaku", "Rzepak ozimy za wcześnie na tym samym polu", "Pszenica ozima: 2. sezon z rzędu"],
    );
    assert.match(hintText(t, hints[1]!), /sezonie 2024.*co najmniej 3 lata przerwy/);
    assert.match(hintText(tEn, hints[0]!), /beet cyst nematode/);
    assert.deepEqual([...hintsByCell(hints).keys()], ["f:2025", "f:2026", "f:2028"]);
  });
});
