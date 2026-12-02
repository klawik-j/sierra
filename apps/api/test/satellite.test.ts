import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, describe, mock, test } from "node:test";
import { fromArrayBuffer } from "geotiff";
import type { SatelliteDatesDto, SatelliteImageDto } from "@sierra/shared";
import { resetGeoportal } from "../src/features/fields/geoportal.js";
import { toUtm } from "../src/features/satellite/grid.js";
import { clearFailures } from "../src/features/satellite/limit.js";
import { clearSceneCache } from "../src/features/satellite/stac.js";
import { fakeGeoportal, GOSLINOWO_64, GOSLINOWO_69, MUNIAKOWICE_500 } from "./fields-geoportal-fake.js";
import { fakeSatellite, SCENES } from "./satellite-fake.js";
import { startApp, stopApp, twoFarms, type Client } from "./helpers.js";

let owner: Client, worker: Client, stranger: Client;
let a: string, b: string;
let sat: ReturnType<typeof fakeSatellite>;

const newField = async (name: string, parcels: string[]) => {
  const id = (await owner.ok("POST", `${a}/assets`, { kind: "field", name, type: "arable" })).id as string;
  for (const teryt of parcels) await owner.ok("POST", `${a}/fields/${id}/parcels`, { teryt });
  return id;
};
const dates = (id: string, season = "2027", c = owner) => c.ok<SatelliteDatesDto>("GET", `${a}/fields/${id}/satellite?season=${season}`);
const image = (id: string, scene: string, c = owner) => c.ok<SatelliteImageDto>("GET", `${a}/fields/${id}/satellite/${scene}`);

/** A band of a recorded image, read straight from the fixture file. */
async function fixtureBand(scene: string, file: string) {
  const buf = readFileSync(new URL(`./satellite-fixtures/${scene}-${file}.tif`, import.meta.url));
  const img = await (await fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))).getImage();
  const [data] = (await img.readRasters()) as unknown as ArrayLike<number>[];
  return { data: data!, origin: img.getOrigin(), width: img.getWidth(), size: img.getResolution()[0]! };
}

before(async () => {
  await startApp({ GEOPORTAL_RATE_LIMIT: "1000", SATELLITE_RATE_LIMIT: "1000" });
  const farms = await twoFarms();
  ({ ownerA: owner, workerA: worker, ownerB: stranger } = farms);
  a = `/api/o/${farms.orgA}`;
  b = `/api/o/${farms.orgB}`;
});

beforeEach(() => {
  mock.restoreAll();
  resetGeoportal();
  clearSceneCache();
  clearFailures();
  delete process.env.SATELLITE_CHECK_BUDGET_MS;
  fakeGeoportal();
  sat = fakeSatellite();
});

after(async () => {
  mock.restoreAll();
  await stopApp();
});

describe("dates with a usable image", () => {
  test("newest first; cloudy dates, other processings, images off the field and incomplete entries are left out", async () => {
    const id = await newField("Pole za lasem", [GOSLINOWO_64, GOSLINOWO_69]);
    const got = await dates(id);
    assert.equal(got.status, "ok");
    assert.equal(got.season, 2027);
    assert.equal(got.from, "2026-08-01");
    assert.deepEqual(
      got.dates.map((d) => d.sceneId),
      [SCENES.november, SCENES.august, SCENES.partly],
    );
    assert.deepEqual(
      got.dates.map((d) => d.date),
      ["2026-11-29", "2026-08-27", "2026-08-01"],
    );
    assert.deepEqual(
      got.dates.map((d) => d.clearPct),
      [100, 100, 60],
    );
    // 2 December (both passes under cirrus) and 20 November.
    assert.equal(got.cloudy, 2);
    assert.equal(got.pending, 0);
    assert.equal(got.failed, 0);
  });

  test("each image is checked once: a second visit reads nothing again", async () => {
    const id = await newField("Raz", [GOSLINOWO_69]);
    await dates(id);
    const images = sat.count("images");
    const stac = sat.count("stac");
    assert.ok(images > 0 && stac > 0);
    await dates(id);
    assert.equal(sat.count("images"), images, "the checks are kept in the database");
    assert.equal(sat.count("stac"), stac, "the catalogue answer is kept for an hour");
  });

  test("dates are checked a few at a time; the rest are pending until asked again", async () => {
    const id = await newField("Powoli", [GOSLINOWO_64, GOSLINOWO_69]);
    process.env.SATELLITE_CHECK_BUDGET_MS = "0";
    const first = await dates(id);
    assert.deepEqual(first.dates, []);
    assert.equal(first.pending, 5, "five days with an image that covers the field");
    delete process.env.SATELLITE_CHECK_BUDGET_MS;
    const second = await dates(id);
    assert.equal(second.pending, 0);
    assert.equal(second.dates[0]!.sceneId, SCENES.november);
  });

  test("a season that has not started has no dates and asks nothing; seasons are harvest years", async () => {
    const id = await newField("Przyszłość", [GOSLINOWO_69]);
    const got = await dates(id, "2099");
    assert.deepEqual({ ...got, to: undefined }, { status: "ok", season: 2099, from: "2098-08-01", to: undefined, dates: [], cloudy: 0, pending: 0, failed: 0 });
    assert.equal(sat.count("stac"), 0);
    assert.equal((await owner.call("GET", `${a}/fields/${id}/satellite?season=zbiory`)).status, 400);
    // August to October belongs to both neighbouring seasons.
    assert.deepEqual(
      (await dates(id, "2026")).dates.map((d) => d.date),
      ["2026-08-27", "2026-08-01"],
    );
  });

  test("the current season when none is asked for", async () => {
    const id = await newField("Teraz", [GOSLINOWO_69]);
    const got = await owner.ok<SatelliteDatesDto>("GET", `${a}/fields/${id}/satellite`);
    const today = new Date();
    assert.equal(got.season, today.getMonth() >= 7 ? today.getFullYear() + 1 : today.getFullYear());
  });

  test("a field without an outline, or one too large to read, says so", async () => {
    const bare = (await owner.ok("POST", `${a}/assets`, { kind: "field", name: "Łąka", type: "meadow", details: { usableAreaHa: 2 } })).id as string;
    assert.equal((await dates(bare)).status, "no_outline");
    assert.equal((await owner.call("GET", `${a}/fields/${bare}/satellite/${SCENES.august}`)).status, 404);
    // Goślinowo near Gniezno and Muniakowice near Kraków: one outline 250 km across.
    const huge = await newField("Daleko", [GOSLINOWO_64, MUNIAKOWICE_500]);
    assert.equal((await dates(huge)).status, "too_large");
    assert.equal(sat.count("images"), 0);
  });
});

describe("an image of a date", () => {
  test("both index maps on their UTM grids, clipped to the field, with values computed from the raw bands", async () => {
    const id = await newField("Pole za lasem", [GOSLINOWO_64, GOSLINOWO_69]);
    await dates(id);
    const got = await image(id, SCENES.august);
    assert.equal(got.date, "2026-08-27");
    assert.equal(got.satellite, "Sentinel-2B");
    assert.equal(got.clearPct, 100);

    const { ndvi, ndmi } = got;
    assert.equal(ndvi.grid.epsg, 32633);
    assert.equal(ndvi.grid.size, 10);
    assert.equal(ndmi.grid.size, 20);
    assert.equal(ndmi.grid.width * 2, ndvi.grid.width);
    assert.deepEqual([ndmi.grid.x, ndmi.grid.y], [ndvi.grid.x, ndvi.grid.y]);
    for (const layer of [ndvi, ndmi]) {
      const n = layer.grid.width * layer.grid.height;
      assert.equal(layer.values.length, n);
      assert.equal(layer.sky.length, n);
      assert.equal(layer.inside.length, n);
      assert.equal([...layer.inside].filter((c) => c === "1").length, layer.stats.pixels);
      assert.equal(layer.stats.clear, layer.stats.pixels, "a clear day");
    }
    // 6.18 ha is about 620 pixels of 10 m and 155 of 20 m.
    assert.ok(Math.abs(ndvi.stats.pixels - 618) < 15, `${ndvi.stats.pixels}`);
    assert.ok(Math.abs(ndmi.stats.pixels - 155) < 10, `${ndmi.stats.pixels}`);
    assert.ok(ndvi.stats.mean! > 0.5 && ndvi.stats.mean! < 0.75, `${ndvi.stats.mean}`);
    assert.ok(ndvi.stats.p2! >= ndvi.stats.min! && ndvi.stats.p98! <= ndvi.stats.max!);

    // A pixel in the middle of the field by hand, from the recorded bands: (B08 − B04) / (B08 + B04); this archive has the offset taken off.
    const [x, y] = toUtm(32633, [17.6212, 52.5692]);
    const red = await fixtureBand(SCENES.august, "B04");
    const nir = await fixtureBand(SCENES.august, "B08");
    const at = (band: typeof red) => band.data[Math.floor((band.origin[1]! - y) / 10) * band.width + Math.floor((x - band.origin[0]!) / 10)]!;
    const expected = Math.round(((at(nir) - at(red)) / (at(nir) + at(red))) * 1000) / 1000;
    const i = Math.floor((ndvi.grid.y - y) / 10) * ndvi.grid.width + Math.floor((x - ndvi.grid.x) / 10);
    assert.equal(ndvi.inside[i], "1");
    assert.equal(ndvi.values[i], expected);

    const b8a = await fixtureBand(SCENES.august, "B8A");
    const b11 = await fixtureBand(SCENES.august, "B11");
    const at20 = (band: typeof red) => band.data[Math.floor((band.origin[1]! - y) / 20) * band.width + Math.floor((x - band.origin[0]!) / 20)]!;
    const j = Math.floor((ndmi.grid.y - y) / 20) * ndmi.grid.width + Math.floor((x - ndmi.grid.x) / 20);
    assert.equal(ndmi.values[j], Math.round(((at20(b8a) - at20(b11)) / (at20(b8a) + at20(b11))) * 1000) / 1000);

    // The corners place the grid on the map: the north-west one is the grid's x, y in WGS84.
    const [cx, cy] = toUtm(32633, ndvi.grid.corners.nw);
    assert.ok(Math.abs(cx - ndvi.grid.x) < 0.01 && Math.abs(cy - ndvi.grid.y) < 0.01);
  });

  test("computed once, then served from the database", async () => {
    const id = await newField("Raz", [GOSLINOWO_69]);
    await dates(id);
    const first = await image(id, SCENES.november);
    const reads = sat.count("images");
    assert.deepEqual(await image(id, SCENES.november), first);
    assert.equal(sat.count("images"), reads);
  });

  test("cloud over part of the field leaves those pixels without a value", async () => {
    const id = await newField("Chmury", [GOSLINOWO_64, GOSLINOWO_69]);
    await dates(id);
    const { ndvi } = await image(id, SCENES.partly);
    assert.ok(ndvi.stats.clear < ndvi.stats.pixels);
    const hidden = [...ndvi.sky].map((s, i) => (s !== "0" ? i : -1)).filter((i) => i >= 0);
    assert.ok(hidden.length > 0);
    assert.ok(hidden.every((i) => ndvi.values[i] === null));
  });

  test("everyone in the farm sees it; another farm and unknown images do not exist", async () => {
    const id = await newField("Wspólne", [GOSLINOWO_64, GOSLINOWO_69]);
    assert.equal((await dates(id, "2027", worker)).dates.length, 3);
    assert.equal((await image(id, SCENES.august, worker)).date, "2026-08-27");
    assert.equal((await stranger.call("GET", `${b}/fields/${id}/satellite?season=2027`)).status, 404);
    assert.equal((await stranger.call("GET", `${b}/fields/${id}/satellite/${SCENES.august}`)).status, 404);
    // Valid names, but not found for this field: never checked, or not a Sentinel-2 id at all.
    assert.equal((await owner.call("GET", `${a}/fields/${id}/satellite/S2A_34UCE_20260601_0_L2A`)).status, 404);
    assert.equal((await owner.call("GET", `${a}/fields/${id}/satellite/..%2F..%2Fetc`)).status, 404);
    const machine = (await owner.ok("POST", `${a}/assets`, { kind: "machine", name: "Ursus", type: "tractor" })).id;
    assert.equal((await owner.call("GET", `${a}/fields/${machine}/satellite`)).status, 404);
  });

  test("a new outline drops the images of the old one", async () => {
    const id = await newField("Zmiana", [GOSLINOWO_64, GOSLINOWO_69]);
    await dates(id);
    const before = (await image(id, SCENES.august)).ndvi.stats.pixels;
    const field = await owner.ok<{ parcels: { id: string; number: string }[] }>("GET", `${a}/fields/${id}`);
    await owner.ok("DELETE", `${a}/fields/${id}/parcels/${field.parcels.find((p) => p.number === "69")!.id}`);
    assert.equal((await owner.call("GET", `${a}/fields/${id}/satellite/${SCENES.august}`)).status, 404, "not until it is checked for the new outline");
    await dates(id);
    const after = (await image(id, SCENES.august)).ndvi.stats.pixels;
    assert.ok(after < before - 100, `${after} < ${before}`);
  });

  test("a deleted field's images are gone with it", async () => {
    const id = await newField("Usunięte", [GOSLINOWO_69]);
    await dates(id);
    await owner.ok("DELETE", `${a}/assets/${id}`);
    assert.equal((await owner.call("GET", `${a}/fields/${id}/satellite?season=2027`)).status, 404);
    assert.equal((await owner.call("GET", `${a}/fields/${id}/satellite/${SCENES.august}`)).status, 404);
  });
});

describe("when the satellite services fail", () => {
  test("the catalogue down answers satellite_unavailable", async () => {
    const id = await newField("Bez katalogu", [GOSLINOWO_69]);
    sat.stacDown = true;
    const res = await owner.call("GET", `${a}/fields/${id}/satellite?season=2027`);
    assert.equal(res.status, 502);
    assert.equal(res.body.error, "satellite_unavailable");
  });

  test("images that cannot be read are tried again, then left alone", async () => {
    const id = await newField("Bez zdjęć", [GOSLINOWO_64, GOSLINOWO_69]);
    sat.imagesDown = true;
    const first = await dates(id);
    assert.equal(first.pending, 5, "one failure: still worth another try");
    const second = await dates(id);
    assert.deepEqual([second.pending, second.failed, second.dates.length], [0, 5, 0]);
    sat.imagesDown = false;
    clearFailures();
    assert.equal((await dates(id)).dates.length, 3);
  });

  test("an image that cannot be read when opened answers satellite_unavailable and can be opened later", async () => {
    const id = await newField("Później", [GOSLINOWO_69]);
    await dates(id);
    sat.imagesDown = true;
    const res = await owner.call("GET", `${a}/fields/${id}/satellite/${SCENES.august}`);
    assert.equal(res.status, 502);
    assert.equal(res.body.error, "satellite_unavailable");
    sat.imagesDown = false;
    assert.equal((await image(id, SCENES.august)).date, "2026-08-27");
  });
});
