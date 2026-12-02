import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { skyCodes, satelliteWindow, SCENE_ID_PATTERN } from "@sierra/shared";
import { limiter, shared } from "../src/features/satellite/limit.js";
import { clearPctOf, indexLayer, normalizedDifference, skyOf, statsOf } from "../src/features/satellite/raster.js";

import { fieldGrid, gridDto, toLonLat, toUtm } from "../src/features/satellite/grid.js";
import { dedupe, offsetOf, sceneOf } from "../src/features/satellite/stac.js";

describe("reflectance offset", () => {
  test("Earth Search files with the offset removed are read as they are; the catalogue's offset -0.1 is not applied again", () => {
    assert.equal(offsetOf({ "s2:processing_baseline": "05.12", "earthsearch:boa_offset_applied": true }), 0);
    // An ESA file from baseline 04.00 on, as delivered: every pixel carries +1000.
    assert.equal(offsetOf({ "s2:processing_baseline": "04.00", "earthsearch:boa_offset_applied": false }), 1000);
    assert.equal(offsetOf({ "s2:processing_baseline": "05.10" }), 1000);
    // Before 2022 there was no offset.
    assert.equal(offsetOf({ "s2:processing_baseline": "03.00", "earthsearch:boa_offset_applied": false }), 0);
    assert.equal(offsetOf({}), 0);
  });

  test("an index from raw values: the same pixel read from ESA's file (+1000) and Earth Search's gives the same NDVI", () => {
    // Pixel of 27 Aug 2026 checked against Microsoft Planetary Computer's copy of the same image.
    assert.equal(Math.round(normalizedDifference(2205, 948, 0)! * 1e4) / 1e4, 0.3987);
    assert.equal(Math.round(normalizedDifference(3205, 1948, 1000)! * 1e4) / 1e4, 0.3987);
    // Forgetting the offset would give 0.244, a plausible and wrong value.
    assert.notEqual(Math.round(normalizedDifference(3205, 1948, 0)! * 1e3) / 1e3, 0.399);
  });

  test("no data and no signal give no value", () => {
    assert.equal(normalizedDifference(0, 500, 0), null);
    assert.equal(normalizedDifference(500, 0, 0), null);
    assert.equal(normalizedDifference(900, 950, 1000), null, "both below the offset: no reflectance at all");
    assert.equal(normalizedDifference(1500, 900, 1000), 1, "a band below the offset reads as zero");
  });
});

describe("scene classification", () => {
  test("only vegetation, soil, water and unclassified pixels count as seen", () => {
    const expected: Record<number, string> = { 0: "nodata", 1: "nodata", 2: "shadow", 3: "shadow", 4: "clear", 5: "clear", 6: "clear", 7: "clear", 8: "cloud", 9: "cloud", 10: "cloud", 11: "snow" };
    for (const [scl, state] of Object.entries(expected)) assert.equal(skyOf(Number(scl)), skyCodes[state as keyof typeof skyCodes], `SCL ${scl}`);
  });

  test("the share of the field that was clear is counted on the field's 10 m pixels", () => {
    // 4 × 2 pixels of 10 m, all inside; the 20 m classification is 2 × 1: clear and cloud.
    const g = { epsg: 32633, x: 0, y: 0, col: 0, row: 0, width: 4, height: 2, inside10: new Uint8Array(8).fill(1), inside20: new Uint8Array(2).fill(1) };
    assert.equal(clearPctOf(g, [4, 9]), 50);
    assert.equal(clearPctOf({ ...g, inside10: new Uint8Array(8) }, [4, 9]), 0, "a field without pixels has nothing clear");
  });
});

describe("statistics", () => {
  test("over the pixels inside the field that have a value", () => {
    const values = [0.1, 0.5, null, 0.9, 0.3];
    const inside = Uint8Array.from([1, 1, 1, 0, 1]);
    assert.deepEqual(statsOf(values, inside), { pixels: 4, clear: 3, mean: 0.3, min: 0.1, max: 0.5, p2: 0.1, p98: 0.5 });
    assert.deepEqual(statsOf([null, null], Uint8Array.from([1, 1])), { pixels: 2, clear: 0, mean: null, min: null, max: null, p2: null, p98: null });
  });

  test("an index layer keeps a value only where the view was clear, and marks missing data", () => {
    const g = { epsg: 32633, x: 677260, y: 5827980, col: 0, row: 0, width: 2, height: 2, inside10: Uint8Array.from([1, 1, 0, 1]), inside20: Uint8Array.from([1]) };
    const layer = indexLayer("ndvi", g, 10, [3000, 3000, 0, 3000], [1000, 1000, 1000, 1000], [4], 0);
    assert.deepEqual(layer.values, [0.5, 0.5, null, 0.5]);
    assert.equal(layer.sky, "0040");
    assert.equal(layer.inside, "1101");
    assert.equal(layer.stats.clear, 3);
    const cloudy = indexLayer("ndmi", g, 20, [3000], [1000], [9], 0);
    assert.deepEqual([cloudy.values, cloudy.sky, cloudy.stats.clear], [[null], "1", 0]);
  });
});

describe("the field on the image's grid", () => {
  test("a window on the 20 m lines, with pixels inside the outline marked at both sizes", () => {
    // A 100 m square, 2 m off the 10 m lines (so no pixel centre sits on its edge), on the grid of tile 33UXU.
    const corner = (x: number, y: number) => toLonLat(32633, [x, y]);
    const ring = [corner(677502, 5827502), corner(677602, 5827502), corner(677602, 5827602), corner(677502, 5827602), corner(677502, 5827502)];
    const g = fieldGrid({ type: "Polygon", coordinates: [ring] }, 32633, [600000, 5900040])!;
    assert.equal((g.x - 600000) % 20, 0);
    assert.equal((5900040 - g.y) % 20, 0);
    assert.equal(g.width % 2, 0);
    assert.ok(g.x <= 677502 - 20 && g.y >= 5827602 + 20, "with a margin around the field");
    assert.equal(g.inside10.reduce((s, v) => s + v, 0), 100, "a 100 m square holds 100 pixel centres of 10 m");
    assert.equal(g.inside20.reduce((s, v) => s + v, 0), 25);
  });

  test("a field wider than 3 km is not read", () => {
    const ring = [toLonLat(32633, [670000, 5820000]), toLonLat(32633, [673100, 5820000]), toLonLat(32633, [673100, 5820500]), toLonLat(32633, [670000, 5820000])];
    assert.equal(fieldGrid({ type: "Polygon", coordinates: [ring] }, 32633, [600000, 5900040]), null);
  });

  test("four corners place the whole grid: inside the largest grid (3 km) interpolating them is within 30 cm of the projection, 3% of a pixel", () => {
    const g = { epsg: 34 + 32600, x: 400000, y: 5900000, col: 0, row: 0, width: 300, height: 300, inside10: new Uint8Array(0), inside20: new Uint8Array(0) };
    const { corners } = gridDto(g, 10);
    for (const [u, v] of [[0.5, 0.5], [0.25, 0.75], [0.9, 0.1]] as const) {
      const lon = (1 - u) * (1 - v) * corners.nw[0] + u * (1 - v) * corners.ne[0] + u * v * corners.se[0] + (1 - u) * v * corners.sw[0];
      const lat = (1 - u) * (1 - v) * corners.nw[1] + u * (1 - v) * corners.ne[1] + u * v * corners.se[1] + (1 - u) * v * corners.sw[1];
      const [x, y] = toUtm(g.epsg, [lon, lat]);
      assert.ok(Math.hypot(x - (g.x + u * 3000), y - (g.y - v * 3000)) < 0.3, `${u},${v}`);
    }
    // And the corners are the grid's own: UTM zone 34 is rotated against north, so they are not a lon/lat rectangle.
    assert.notEqual(corners.nw[0], corners.sw[0]);
    assert.deepEqual(toUtm(g.epsg, corners.nw).map(Math.round), [400000, 5900000]);
    assert.throws(() => toLonLat(32700, [0, 0]), /UTM/);
  });
});

describe("catalogue entries", () => {
  const item = (id: string, baseline: string, extra: object = {}) => ({
    id,
    geometry: { type: "Polygon" as const, coordinates: [[[17, 52], [18, 52], [18, 53], [17, 53], [17, 52]]] },
    properties: { datetime: "2026-08-27T10:00:19Z", "proj:epsg": 32633, "s2:processing_baseline": baseline, "eo:cloud_cover": 3 },
    assets: Object.fromEntries(["red", "nir", "nir08", "swir16", "scl"].map((b) => [b, { href: `https://x/${id}/${b}.tif`, "proj:transform": [10, 0, 600000, 0, -10, 5900040] }])),
    ...extra,
  });
  const bbox: [number, number, number, number] = [17.6, 52.5, 17.7, 52.6];

  test("a scene with its grid and bands, only when it covers the whole field", () => {
    const scene = sceneOf(item("S2C_33UXU_20260827_0_L2A", "05.12"), bbox)!;
    assert.deepEqual([scene.date, scene.satellite, scene.epsg, scene.origin, scene.offset, scene.tileCloud], ["2026-08-27", "Sentinel-2C", 32633, [600000, 5900040], 1000, 3]);
    assert.equal(sceneOf(item("S2C_33UXU_20260827_0_L2A", "05.12"), [16.9, 52.5, 17.1, 52.6]), null, "half of the field is off the image");
    assert.equal(sceneOf(item("S2C_33UXU_20260827_0_L2A", "05.12", { geometry: null }), bbox), null);
    assert.equal(sceneOf(item("S2C_33UXU_20260827_0_L2A", "05.12", { assets: {} }), bbox), null);
  });

  test("one entry per satellite, tile and day: the newest processing", () => {
    const kept = dedupe([item("S2B_33UXU_20210604_0_L2A", "03.00"), item("S2B_33UXU_20210604_1_L2A", "05.00"), item("S2A_33UXU_20210604_0_L2A", "03.00")]);
    assert.deepEqual(kept.map((i) => i.id).sort(), ["S2A_33UXU_20210604_0_L2A", "S2B_33UXU_20210604_1_L2A"]);
  });

  test("scene ids and season windows", () => {
    assert.ok(SCENE_ID_PATTERN.test("S2B_33UXU_20260827_0_L2A"));
    assert.ok(!SCENE_ID_PATTERN.test("S2B_33UXU_20260827_0_L1C"));
    assert.deepEqual(satelliteWindow(2027), { from: "2026-08-01", to: "2027-10-31" });
  });
});

describe("limits on the server's work", () => {
  test("at most so many at a time, a few more wait, the rest are told to come back", async () => {
    const run = limiter(1, 1);
    let release!: () => void;
    const first = run(() => new Promise<string>((r) => (release = () => r("first"))));
    const second = run(async () => "second");
    await assert.rejects(
      run(async () => "third"),
      (err: { statusCode: number; code: string }) => err.statusCode === 503 && err.code === "satellite_busy",
    );
    release();
    assert.deepEqual(await Promise.all([first, second]), ["first", "second"]);
    assert.equal(await run(async () => "later"), "later");
  });

  test("requests for the same thing share one run", async () => {
    const once = shared<number>();
    let runs = 0;
    const task = async () => ++runs;
    assert.deepEqual(await Promise.all([once("a", task), once("a", task)]), [1, 1]);
    assert.equal(await once("a", task), 2, "a finished run is not kept");
  });
});
