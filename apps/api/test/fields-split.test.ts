import assert from "node:assert/strict";
import { after, before, beforeEach, describe, mock, test } from "node:test";
import { workSeason, type AreaGeometry, type AssetDto, type CropDto, type EconomicsReportDto, type FieldDetailDto } from "@sierra/shared";
import { resetGeoportal } from "../src/features/fields/geoportal.js";
import { fakeGeoportal, GOSLINOWO_64, GOSLINOWO_69 } from "./fields-geoportal-fake.js";
import { M_LAT, M_LON, rect } from "./fields-shapes.js";
import { day, startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, worker: Client, stranger: Client;
let a: string, b: string;

const newField = async (name: string, c = owner, base = a) => (await c.ok("POST", `${base}/assets`, { kind: "field", name, type: "meadow" })).id as string;
const detail = (id: string, c = owner, base = a) => c.ok<FieldDetailDto>("GET", `${base}/fields/${id}`);
const drawn = async (name: string, shape: AreaGeometry, c = owner, base = a) => {
  const id = await newField(name, c, base);
  await c.ok("PUT", `${base}/fields/${id}/boundary`, { boundary: shape });
  return id;
};
/** A north–south line through a longitude, well past the field at both ends. */
const across = (lon: number): [number, number][] => [
  [lon, 52.49],
  [lon, 52.52],
];
const LON = 17.7;
/** 200 m in degrees of longitude here. */
const M200 = 200 * M_LON;

before(async () => {
  await startApp({ GEOPORTAL_RATE_LIMIT: "1000" });
  const farms = await twoFarms();
  ({ ownerA: owner, workerA: worker, ownerB: stranger } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

beforeEach(() => {
  mock.restoreAll();
  resetGeoportal();
  fakeGeoportal();
});

after(async () => {
  mock.restoreAll();
  await stopApp();
});

describe("splitting a field", () => {
  const now = workSeason(day());

  test("a line across makes two fields: the field keeps one piece with its history, the other is new with the crops ahead", async () => {
    const id = await drawn("Duże", rect(LON, 52.5, 400, 200));
    const whole = (await detail(id)).areaHa!;
    await owner.ok("POST", `${a}/crops`, { fieldId: id, season: now - 1, crop: "oats" });
    await owner.ok("POST", `${a}/treatments`, { fieldId: id, season: now - 1, kind: "tillage", date: `${now - 1}-04-01`, areaHa: whole });
    await owner.ok("POST", `${a}/crops`, { fieldId: id, season: now, crop: "winter_wheat", variety: "Bogatka", plannedYield: 8 });
    await owner.ok("POST", `${a}/crops`, { fieldId: id, season: now + 1, crop: "winter_rapeseed", areaHa: 6 });
    // A strip along the western edge.
    await owner.ok("POST", `${a}/fields/${id}/exclusions`, { name: "Rów", kind: "buffer", line: [[LON, 52.49], [LON, 52.51]], widthM: 10 });

    const res = await owner.ok<{ ids: string[] }>("POST", `${a}/fields/${id}/split`, { line: across(LON + M200), names: ["Duże zachód", "Duże wschód"], keep: 0 });
    assert.equal(res.ids.length, 2);
    assert.equal(res.ids[0], id, "the piece at `keep` stays the field");
    const [west, east] = await Promise.all(res.ids.map((x) => detail(x)));
    for (const piece of [west!, east!]) {
      assert.equal(piece.boundarySource, "manual");
      assert.ok(Math.abs(piece.areaHa! - whole / 2) < 0.01, `half of ${whole}: ${piece.areaHa}`);
    }
    assert.deepEqual([west!.exclusionCount, east!.exclusionCount], [1, 0], "the strip goes with the piece it lies on");
    assert.ok(west!.excludedAreaHa > 0 && west!.treatableAreaHa! < west!.areaHa!);
    assert.deepEqual(west!.pastAreas, [{ season: now - 1, areaHa: whole }], "the field's past season keeps the whole area");

    const assets = await owner.ok<AssetDto[]>("GET", `${a}/assets?kind=field`);
    const eastAsset = assets.find((x) => x.id === east!.assetId)!;
    assert.deepEqual([eastAsset.name, eastAsset.type], ["Duże wschód", "meadow"]);
    assert.equal(assets.find((x) => x.id === id)!.name, "Duże zachód");

    const cropsOf = async (fieldId: string) => (await owner.ok<CropDto[]>("GET", `${a}/crops?fieldId=${fieldId}`)).map((c) => [c.season, c.crop, c.variety, c.areaHa, c.plannedYield]).sort();
    assert.deepEqual(await cropsOf(east!.assetId), [
      [now, "winter_wheat", "Bogatka", null, 8],
      [now + 1, "winter_rapeseed", null, 3, null],
    ]);
    assert.deepEqual(await cropsOf(id), [
      [now - 1, "oats", null, null, null],
      [now, "winter_wheat", "Bogatka", null, 8],
      [now + 1, "winter_rapeseed", null, 3, null],
    ], "the past stays, an area set by hand shrinks with the piece");
    const history = await owner.ok<{ entityId: string; action: string }[]>("GET", `${a}/activity?limit=20`);
    assert.ok(history.some((x) => x.entityId === id && x.action === "fieldSplit"));
    assert.ok(history.some((x) => x.entityId === east!.assetId && x.action === "splitFrom"));
  });

  test("a field on parcels: each piece keeps the parcels it lies on", async () => {
    const id = await newField("Na działkach");
    await owner.ok("POST", `${a}/fields/${id}/parcels`, { teryt: GOSLINOWO_64 });
    await owner.ok("POST", `${a}/fields/${id}/parcels`, { teryt: GOSLINOWO_69 });
    const land = await detail(id);
    const ring = (land.boundary as { coordinates: number[][][] }).coordinates[0]!;
    const lons = ring.map((p) => p[0]!);
    const lats = ring.map((p) => p[1]!);
    const mid = (Math.min(...lons) + Math.max(...lons)) / 2;
    const line: [number, number][] = [
      [mid, Math.min(...lats) - 0.001],
      [mid, Math.max(...lats) + 0.001],
    ];
    const { ids } = await owner.ok<{ ids: string[] }>("POST", `${a}/fields/${id}/split`, { line, names: ["A", "B"] });
    const pieces = await Promise.all(ids.map((x) => detail(x)));
    const teryts = new Set(pieces.flatMap((p) => p.parcels.map((x) => x.teryt)));
    assert.deepEqual([...teryts].sort(), [GOSLINOWO_64, GOSLINOWO_69], "no parcel is lost");
    assert.ok(pieces.every((p) => p.parcelCount > 0 && p.areaBasis === "boundary"), "a piece's area is its own outline, not its parcels'");
  });

  test("a line that misses, a stale piece count, a field without an outline; who may split", async () => {
    const id = await drawn("Całe", rect(LON + 0.02, 52.5, 200, 200));
    const split = (body: object, c = owner, base = a, field = id) => c.call("POST", `${base}/fields/${field}/split`, body);
    assert.deepEqual(Object.values(await split({ line: across(LON + 0.05), names: ["x", "y"] })).slice(0, 1), [400]);
    assert.equal((await split({ line: across(LON + 0.05), names: ["x", "y"] })).body.error, "split_line_misses");
    const mid = LON + 0.02 + M200 / 2;
    assert.deepEqual([(await split({ line: across(mid), names: ["x", "y", "z"] })).status, (await split({ line: across(mid), names: ["x", "y", "z"] })).body.error], [409, "split_changed"]);
    assert.equal((await split({ line: across(mid + M200 / 2 - 0.000001), names: ["x", "y"] })).body.error, "split_piece_too_small");
    assert.equal((await split({ line: [[mid, 52.5]], names: ["x", "y"] })).status, 400);
    assert.equal((await split({ line: across(mid), names: ["x", "y"] }, worker)).status, 403);
    assert.equal((await split({ line: across(mid), names: ["x", "y"] }, stranger, b)).status, 404);
    const bare = await newField("Bez granicy");
    assert.equal((await split({ line: across(mid), names: ["x", "y"] }, owner, a, bare)).body.error, "field_no_boundary");
    assert.equal((await detail(id)).areaHa! > 3.9, true, "nothing was cut");
  });
});

describe("merging fields", () => {
  const now = workSeason(day());

  test("neighbours become one field; the others are deleted and keep their history", async () => {
    const left = await drawn("Lewe", rect(LON + 0.1, 52.5, 200, 200));
    const right = await drawn("Prawe", rect(LON + 0.1 + M200, 52.5, 200, 200));
    const leftHa = (await detail(left)).areaHa!;
    const rightHa = (await detail(right)).areaHa!;
    await owner.ok("POST", `${a}/treatments`, { fieldId: right, season: now - 1, kind: "tillage", date: `${now - 1}-04-01`, areaHa: rightHa });
    await owner.ok("POST", `${a}/fields/${right}/exclusions`, { name: "Słup", kind: "buffer", line: [[LON + 0.1 + M200 * 1.5, 52.5009]], widthM: 3 });

    const { id } = await owner.ok<{ id: string }>("POST", `${a}/fields/merge`, { fieldIds: [left, right], name: "Razem" });
    assert.equal(id, left);
    const merged = await detail(id);
    assert.equal(merged.boundary!.type, "Polygon", "dissolved into one outline");
    assert.ok(Math.abs(merged.areaHa! - (leftHa + rightHa)) < 0.001);
    assert.equal(merged.exclusionCount, 1, "excluded areas come along");
    assert.equal((await owner.call("GET", `${a}/fields/${right}`)).status, 404, "the other field is deleted");
    const report = await owner.ok<EconomicsReportDto>("GET", `${a}/economics/report?season=${now - 1}`);
    const row = report.fields.find((f) => f.fieldName === "Prawe")!;
    assert.deepEqual([row.fieldDeleted, row.areaHa], [true, rightHa], "its past season is unchanged");
    assert.equal((await owner.ok<AssetDto>("GET", `${a}/assets/${left}`)).name, "Razem");
  });

  test("fields made of parcels stay so, with every parcel", async () => {
    const one = await newField("Sześćdziesiąt cztery");
    const two = await newField("Sześćdziesiąt dziewięć");
    await owner.ok("POST", `${a}/fields/${one}/parcels`, { teryt: GOSLINOWO_64 });
    await owner.ok("POST", `${a}/fields/${two}/parcels`, { teryt: GOSLINOWO_69 });
    await owner.ok("POST", `${a}/fields/merge`, { fieldIds: [one, two] });
    const merged = await detail(one);
    assert.deepEqual([merged.boundarySource, merged.parcelCount, merged.areaHa, merged.areaBasis], ["parcels", 2, 6.18, "parcels"]);
  });

  test("fields apart, twice the same, another farm's, without an outline; who may merge", async () => {
    const here = await drawn("Tu", rect(LON + 0.2, 52.5, 100, 100));
    const there = await drawn("Tam", rect(LON + 0.21, 52.5, 100, 100));
    const merge = (fieldIds: string[], c = owner, base = a) => c.call("POST", `${base}/fields/merge`, { fieldIds });
    assert.equal((await merge([here, there])).body.error, "fields_not_adjacent");
    assert.equal((await merge([here, here])).status, 400);
    assert.equal((await merge([here])).status, 400);
    const theirs = await drawn("Ich", rect(LON + 0.2 + 100 * M_LON, 52.5, 100, 100), stranger, b);
    assert.equal((await merge([here, theirs])).status, 404);
    assert.equal((await merge([here, there], worker)).status, 403);
    assert.equal((await merge([here, await newField("Pusto")])).body.error, "field_no_boundary");
    assert.equal((await detail(there)).assetId, there, "nothing was merged");
  });
});

describe("excluded areas", () => {
  test("drawn areas and buffers lower the treatable area; overlaps count once; changes recompute it", async () => {
    const id = await drawn("Z oczkiem", rect(LON + 0.3, 52.5, 400, 250));
    const field = await detail(id);
    const pond = rect(LON + 0.3 + M200 / 2, 52.5 + 50 * M_LAT, 50, 50);
    const pondId = (await owner.ok("POST", `${a}/fields/${id}/exclusions`, { name: "Oczko", kind: "area", geometry: pond })).id;
    const one = await detail(id);
    assert.ok(Math.abs(one.excludedAreaHa - 0.25) < 0.005, `a 50 × 50 m pond: ${one.excludedAreaHa}`);
    assert.equal(one.treatableAreaHa, Math.round((field.areaHa! - one.excludedAreaHa) * 1e4) / 1e4);
    assert.deepEqual(one.exclusions.map((e) => [e.name, e.kind, e.line, e.widthM]), [["Oczko", "area", null, null]]);

    // A 20 m strip along the southern edge, half of it outside the field.
    const strip = (await owner.ok("POST", `${a}/fields/${id}/exclusions`, { name: "Woda 20 m", kind: "buffer", line: [[LON + 0.3, 52.5], [LON + 0.3 + 2 * M200, 52.5]], widthM: 20 })).id;
    const two = await detail(id);
    assert.ok(Math.abs(two.excludedAreaHa - (0.25 + 0.8)) < 0.01, `400 m × 20 m inside: ${two.excludedAreaHa}`);
    assert.ok(Math.abs(two.exclusions.find((e) => e.id === strip)!.areaHa - 0.8) < 0.01, "only the part inside the field counts");

    await owner.ok("PUT", `${a}/fields/${id}/exclusions/${strip}`, { name: "Woda 10 m", kind: "buffer", line: [[LON + 0.3, 52.5], [LON + 0.3 + 2 * M200, 52.5]], widthM: 10 });
    assert.ok(Math.abs((await detail(id)).excludedAreaHa - (0.25 + 0.4)) < 0.01);
    // The pond moves onto the strip: the overlap is counted once.
    await owner.ok("PUT", `${a}/fields/${id}/exclusions/${pondId}`, { name: "Oczko", kind: "area", geometry: rect(LON + 0.3 + M200 / 2, 52.5, 50, 50) });
    assert.ok(Math.abs((await detail(id)).excludedAreaHa - (0.25 + 0.4 - 0.05)) < 0.01);

    await owner.ok("DELETE", `${a}/fields/${id}/exclusions/${pondId}`);
    const last = await detail(id);
    assert.equal(last.exclusionCount, 1);
    const listed = (await owner.ok<{ assetId: string; treatableAreaHa: number }[]>("GET", `${a}/fields`)).find((f) => f.assetId === id)!;
    assert.equal(listed.treatableAreaHa, last.treatableAreaHa, "the list has it for the treatment form");
  });

  test("an area off the field, a broken shape, missing parts; who may change them", async () => {
    const id = await drawn("Kontrola", rect(LON + 0.4, 52.5, 200, 200));
    const add = (body: object, c = owner, base = a, field = id) => c.call("POST", `${base}/fields/${field}/exclusions`, body);
    assert.equal((await add({ name: "Daleko", kind: "area", geometry: rect(LON + 0.5, 52.5, 50, 50) })).body.error, "exclusion_outside");
    assert.equal((await add({ name: "Zły", kind: "area", geometry: { type: "Polygon", coordinates: [[[LON + 0.4, 52.5], [LON + 0.401, 52.501], [LON + 0.401, 52.5], [LON + 0.4, 52.501], [LON + 0.4, 52.5]]] } })).body.error, "boundary_self_intersects");
    for (const body of [{ name: "x", kind: "area" }, { name: "x", kind: "buffer", widthM: 5 }, { name: "x", kind: "buffer", line: [[LON + 0.4, 52.5]] }, { name: "", kind: "buffer", line: [[LON + 0.4, 52.5]], widthM: 5 }, { name: "x", kind: "buffer", line: [[LON + 0.4, 52.5]], widthM: 0 }]) {
      assert.equal((await add(body)).status, 400, JSON.stringify(body));
    }
    const pole = { name: "Słup", kind: "buffer", line: [[LON + 0.4 + 0.0005, 52.5005]], widthM: 2 };
    assert.equal((await add(pole, worker)).status, 403);
    assert.equal((await add(pole, stranger, b)).status, 404);
    const poleId = (await add(pole)).body.id as string;
    assert.ok(Math.abs((await detail(id)).excludedAreaHa - 0.0013) < 0.0002, "a circle of 2 m");
    assert.equal((await worker.call("DELETE", `${a}/fields/${id}/exclusions/${poleId}`)).status, 403);
    const elsewhere = await drawn("Inne", rect(LON + 0.45, 52.5, 100, 100));
    assert.equal((await owner.call("DELETE", `${a}/fields/${elsewhere}/exclusions/${poleId}`)).status, 404, "it is another field's");
    assert.equal((await stranger.call("DELETE", `${b}/fields/${id}/exclusions/${poleId}`)).status, 404);
    assert.equal((await worker.ok<FieldDetailDto>("GET", `${a}/fields/${id}`)).exclusions.length, 1, "employees see them");
  });
});
