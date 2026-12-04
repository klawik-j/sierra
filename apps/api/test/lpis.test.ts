import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { areaHa, type CropDto, type FieldCardDto, type FieldDetailDto, type LpisImportDto, type LpisImportResultDto, type LpisParcelDto, type LpisPreviewDto, type ProtectionRecordDto } from "@sierra/shared";
import { rect } from "./fields-shapes.js";
import { multipart, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, admin: Client, worker: Client, stranger: Client;
let a: string, b: string;

const FIXTURES = new URL("../../../packages/shared/test/lpis-fixtures/", import.meta.url);
export const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));
const SEASON = 2026;

const gmlFile = (data: Buffer, name = "062345678-PLA-26-0002_uprawy_2026-04-12godz10-15-00.gml", type = "application/gml+xml") => ({ name, type, data });
const preview = (data: Buffer, c = owner, base = a, season = String(SEASON), name?: string) => {
  const { payload, headers } = multipart({ season }, gmlFile(data, name));
  return c.call("POST", `${base}/lpis/preview`, payload, headers);
};
const importFile = (data: Buffer, body: unknown, c = owner, base = a) => {
  const { payload, headers } = multipart({ data: JSON.stringify(body) }, gmlFile(data));
  return c.call("POST", `${base}/lpis/import`, payload, headers);
};
const parcels = (query = "", c = owner, base = a) => c.ok<LpisParcelDto[]>("GET", `${base}/lpis/parcels${query}`);
const newField = async (name: string, shape = rect(17.6, 52.53, 300, 200), c = owner, base = a) => {
  const id = (await c.ok("POST", `${base}/assets`, { kind: "field", name, type: "arable", details: {} })).id as string;
  await c.ok("PUT", `${base}/fields/${id}/boundary`, { boundary: shape });
  return id;
};

before(async () => {
  await startApp();
  const farms = await twoFarms();
  ({ ownerA: owner, adminA: admin, workerA: worker, ownerB: stranger } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

after(async () => {
  await stopApp();
});

describe("importing the area-aid application", () => {
  let roadField: string, meadow: string, rapeField: string;
  const first = fixture("ewniosekplus-uprawy.gml");
  const corrected = fixture("ewniosekplus-uprawy-korekta.gml");

  before(async () => {
    roadField = await newField("Przy drodze");
    meadow = await newField("Łąka", rect(17.59, 52.52, 200, 200));
  });

  test("the preview reads every parcel, matches it to the field it lies on and suggests what to do; nothing is saved", async () => {
    const res = await preview(first);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const got = res.body as LpisPreviewDto;
    assert.deepEqual([got.season, got.crs, got.farmNumber, got.yearHint, got.warnings, got.removed, got.previous], [SEASON, "EPSG:2180", "062345678", 2026, [], [], null]);
    assert.deepEqual(
      got.parcels.map((p) => [p.designation, p.cropName, p.crop, p.declaredAreaHa, p.status, p.suggested]),
      [
        ["A", "pszenica zwyczajna ozima", "winter_wheat", 5.47, "new", { action: "field", fieldId: roadField }],
        ["B", "rzepak ozimy", "winter_rapeseed", 4.5, "new", { action: "create" }],
        ["C", "kukurydza na ziarno", "grain_maize", 1.5, "new", { action: "create" }],
      ],
    );
    const [parcelA, parcelB] = got.parcels;
    assert.equal(parcelA!.geometry!.type, "Polygon");
    assert.equal(parcelA!.geometry!.coordinates.length, 2, "the pond is a hole");
    assert.equal(parcelB!.geometry!.type, "MultiPolygon");
    assert.ok(Math.abs(parcelA!.areaHa! - 5.476) < 0.005, `measured ${parcelA!.areaHa}`);
    const overlap = parcelA!.overlaps[0]!;
    assert.equal(overlap.fieldId, roadField);
    assert.ok(overlap.shareOfParcel > 0.99 && Math.abs(overlap.shareOfField - 5.476 / 6) < 0.01, JSON.stringify(overlap));
    assert.deepEqual([parcelA!.payments, parcelA!.ecoSchemes, parcelA!.problem], [["PWD_2327", "UPP_2327"], ["E_ZSU"], null]);
    assert.deepEqual(parcelB!.overlaps, []);
    assert.deepEqual(await parcels(), []);
  });

  test("only owners and admins import; everyone who sees fields reads what was imported", async () => {
    assert.equal((await preview(first, worker)).status, 403);
    assert.equal((await importFile(first, { season: SEASON, decisions: [] }, worker)).status, 403);
    assert.equal((await preview(first, admin)).status, 200);
    assert.deepEqual(await parcels("", worker), []);
  });

  test("import links a parcel to its field, makes a new field of another, leaves one out, and sets the season's crops", async () => {
    const res = await importFile(first, {
      season: SEASON,
      decisions: [
        { designation: "A", action: "field", fieldId: roadField, crop: "winter_wheat", setCrop: true },
        { designation: "B", action: "create", name: "Rzepak za drogą", crop: "winter_rapeseed", setCrop: true },
        { designation: "C", action: "skip", crop: "grain_maize" },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const result = res.body as LpisImportResultDto;
    assert.deepEqual([result.season, result.imported, result.createdFieldIds.length, result.cropsSet, result.removed], [SEASON, 2, 1, 2, 0]);
    rapeField = result.createdFieldIds[0]!;

    const saved = await parcels(`?season=${SEASON}`, worker);
    assert.deepEqual(
      saved.map((p) => [p.designation, p.fieldId, p.crop, p.cropName, p.declaredAreaHa, p.season]),
      [
        ["A", roadField, "winter_wheat", "pszenica zwyczajna ozima", 5.47, SEASON],
        ["B", rapeField, "winter_rapeseed", "rzepak ozimy", 4.5, SEASON],
      ],
    );
    assert.deepEqual((await parcels(`?fieldId=${roadField}`)).map((p) => p.designation), ["A"]);

    const made = await owner.ok<FieldDetailDto>("GET", `${a}/fields/${rapeField}`);
    assert.deepEqual([made.boundarySource, made.areaBasis, made.boundary!.type], ["manual", "boundary", "MultiPolygon"]);
    assert.equal(made.areaHa, areaHa(saved[1]!.geometry!));
    const asset = await owner.ok<{ name: string; type: string }>("GET", `${a}/assets/${rapeField}`);
    assert.deepEqual([asset.name, asset.type], ["Rzepak za drogą", "arable"]);

    const crops = await owner.ok<CropDto[]>("GET", `${a}/crops?season=${SEASON}`);
    assert.deepEqual(crops.map((c) => [c.fieldId, c.crop, c.role]).sort(), [
      [rapeField, "winter_rapeseed", "main"],
      [roadField, "winter_wheat", "main"],
    ].sort());

    const imports = await owner.ok<LpisImportDto[]>("GET", `${a}/lpis/imports`);
    assert.deepEqual(
      imports.map((i) => [i.season, i.source, i.parcelCount, i.skipped, i.importedByName, i.farmNumber, i.fileName]),
      [[SEASON, "ewniosekplus-gml", 2, ["C"], "Olga Owner", "062345678", "062345678-PLA-26-0002_uprawy_2026-04-12godz10-15-00.gml"]],
    );
    const history = await owner.ok<{ entityId: string; action: string; data: { designations?: string[] } }[]>("GET", `${a}/activity?limit=10`);
    assert.ok(history.some((h) => h.entityId === roadField && h.action === "lpisImported" && h.data.designations?.join() === "A"));
  });

  test("the plant protection record and the field card name the agricultural parcels; a field without any still asks for a location", async () => {
    const product = (await owner.ok("POST", `${a}/products`, { name: "Mustang Forte 195 SE", kind: "plant_protection", unit: "l", registrationNo: "R-47/2011" })).id;
    const wheat = (await owner.ok<CropDto[]>("GET", `${a}/crops?season=${SEASON}&fieldId=${roadField}`))[0]!.id;
    const spray = (fieldId: string) =>
      owner.ok("POST", `${a}/treatments`, { fieldId, cropId: fieldId === roadField ? wheat : null, season: SEASON, kind: "spraying", date: `${SEASON}-04-20`, startTime: "06:30", areaHa: 4, bbch: 25, reason: "Chwasty", products: [{ productId: product, dose: 0.8 }] });
    await spray(roadField);
    await spray(meadow);
    const record = await owner.ok<ProtectionRecordDto>("GET", `${a}/records/protection?season=${SEASON}`);
    const byField = new Map(record.rows.map((r) => [r.fieldId, r]));
    assert.deepEqual([byField.get(roadField)!.lpis, byField.get(roadField)!.parcels, byField.get(roadField)!.gaps], [["A"], [], []]);
    assert.deepEqual([byField.get(meadow)!.lpis, byField.get(meadow)!.gaps], [[], ["crop", "location"]]);
    const card = await worker.ok<FieldCardDto>("GET", `${a}/records/fields/${roadField}?season=${SEASON}`);
    assert.deepEqual(
      card.lpis.map((l) => [l.season, l.designation, l.cropName, l.declaredAreaHa]),
      [[SEASON, "A", "pszenica zwyczajna ozima", 5.47]],
    );
    assert.deepEqual((await owner.ok<FieldCardDto>("GET", `${a}/records/fields/${roadField}?season=${SEASON + 1}`)).lpis, []);
  });

  test("a corrected application shows what changed, keeps what was left out left out, and applies on confirmation", async () => {
    const got = (await preview(corrected)).body as LpisPreviewDto;
    assert.deepEqual(
      got.parcels.map((p) => [p.designation, p.status, p.changes, p.suggested.action, p.crop]),
      [
        ["A", "changed", ["area", "shape"], "field", "winter_wheat"],
        ["C", "skipped", [], "skip", "silage_maize"],
        ["D", "new", [], "create", "peas"],
      ],
    );
    assert.equal(got.parcels[0]!.before!.declaredAreaHa, 5.47);
    assert.equal(got.parcels[0]!.declaredAreaHa, 5.28);
    assert.deepEqual(got.removed.map((r) => [r.designation, r.fieldId]), [["B", rapeField]]);
    assert.equal(got.previous!.parcelCount, 2);

    const res = await importFile(corrected, {
      season: SEASON,
      decisions: [
        { designation: "A", action: "field", fieldId: roadField, crop: "winter_wheat", setCrop: true },
        { designation: "C", action: "skip" },
        { designation: "D", action: "create", crop: "peas", setCrop: false },
      ],
    });
    const result = res.body as LpisImportResultDto;
    assert.deepEqual([result.imported, result.createdFieldIds.length, result.cropsSet, result.removed], [2, 1, 0, 1], "the wheat was already set");
    const saved = await parcels(`?season=${SEASON}`);
    assert.deepEqual(saved.map((p) => [p.designation, p.declaredAreaHa]), [["A", 5.28], ["D", 1.2]]);
    const made = await owner.ok<{ name: string }>("GET", `${a}/assets/${result.createdFieldIds[0]}`);
    assert.equal(made.name, "D – groch siewny", "named after the designation and the crop");
    assert.equal((await owner.ok<FieldDetailDto>("GET", `${a}/fields/${rapeField}`)).assetId, rapeField, "a removed parcel's field stays");
    // The same file again changes nothing.
    const again = (await preview(corrected)).body as LpisPreviewDto;
    assert.deepEqual(again.parcels.map((p) => p.status), ["unchanged", "skipped", "unchanged"]);
    assert.deepEqual(again.removed, []);
  });

  test("an imported parcel can be moved to another field or removed, and the season's application deleted", async () => {
    const [parcelA] = await parcels(`?season=${SEASON}`);
    assert.equal((await admin.call("PATCH", `${a}/lpis/parcels/${parcelA!.id}`, { fieldId: meadow })).status, 200);
    assert.equal((await parcels(`?fieldId=${meadow}`))[0]!.designation, "A");
    assert.equal((await worker.call("PATCH", `${a}/lpis/parcels/${parcelA!.id}`, { fieldId: roadField })).status, 403);
    assert.equal((await worker.call("DELETE", `${a}/lpis/parcels/${parcelA!.id}`)).status, 403);
    assert.equal((await owner.call("DELETE", `${a}/lpis/parcels/${parcelA!.id}`)).status, 200);
    assert.deepEqual((await parcels(`?season=${SEASON}`)).map((p) => p.designation), ["D"]);
    assert.equal((await owner.ok<LpisImportDto[]>("GET", `${a}/lpis/imports`))[0]!.parcelCount, 1);
    assert.equal((await worker.call("DELETE", `${a}/lpis/imports/${SEASON}`)).status, 403);
    assert.equal((await owner.call("DELETE", `${a}/lpis/imports/${SEASON}`)).status, 200);
    assert.deepEqual(await parcels(), []);
    assert.deepEqual(await owner.ok("GET", `${a}/lpis/imports`), []);
  });

  test("another farm sees nothing, and cannot link to, move or remove this farm's data", async () => {
    await importFile(first, { season: SEASON, decisions: [{ designation: "A", action: "field", fieldId: roadField }] });
    const [mine] = await parcels();
    assert.deepEqual(await parcels("", stranger, b), []);
    assert.deepEqual(await stranger.ok("GET", `${b}/lpis/imports`), []);
    assert.equal((await importFile(first, { season: SEASON, decisions: [{ designation: "A", action: "field", fieldId: roadField }] }, stranger, b)).status, 404);
    assert.equal((await stranger.call("PATCH", `${b}/lpis/parcels/${mine!.id}`, { fieldId: roadField })).status, 404);
    assert.equal((await stranger.call("DELETE", `${b}/lpis/parcels/${mine!.id}`)).status, 404);
    assert.equal((await stranger.call("GET", `${a}/lpis/parcels`)).status, 404);
    const theirs = await newField("Obce", rect(17.6, 52.53, 300, 200), stranger, b);
    assert.equal((await owner.call("PATCH", `${a}/lpis/parcels/${mine!.id}`, { fieldId: theirs })).status, 404);
    // Their preview matches their own field only.
    const got = (await preview(first, stranger, b)).body as LpisPreviewDto;
    assert.deepEqual(got.parcels[0]!.suggested, { action: "field", fieldId: theirs });
    assert.deepEqual(got.removed, []);
  });

  test("decisions must fit the file: a parcel it lacks, one decided twice, a field to link or an outline to make a field of", async () => {
    const decide = (decisions: unknown[]) => importFile(first, { season: SEASON, decisions });
    assert.equal((await decide([{ designation: "Z", action: "skip" }])).status, 409);
    assert.equal((await decide([{ designation: "Z", action: "skip" }])).body.error, "lpis_file_changed");
    const twice = await decide([
      { designation: "A", action: "skip" },
      { designation: "A", action: "skip" },
    ]);
    assert.deepEqual([twice.status, twice.body.error], [400, "validation"]);
    const noField = await decide([{ designation: "A", action: "field" }]);
    assert.deepEqual([noField.status, noField.body.error, noField.body.issues[0].path], [400, "validation", "decisions.0.fieldId"]);
    assert.equal((await decide([{ designation: "A", action: "field", fieldId: "nope" }])).status, 404);
    const bad = await importFile(first, { season: 1800, decisions: [] });
    assert.deepEqual([bad.status, bad.body.issues[0].path], [400, "season"]);
    const { payload, headers } = multipart({ data: "{not json" }, gmlFile(first));
    assert.equal((await owner.call("POST", `${a}/lpis/import`, payload, headers)).body.error, "validation");
  });
});
