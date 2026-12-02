import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SatelliteLayerDto } from "@sierra/shared";
import { colorAt, colorize, fixedRange, hiddenPct, pixelAt, rangeOf, ramps } from "../src/features/satellite/colors";

/** A 2 × 2 grid of 10 m pixels near Gniezno, turned slightly against north as a UTM grid is. */
function layer(values: (number | null)[], over: Partial<SatelliteLayerDto> = {}): SatelliteLayerDto {
  return {
    index: "ndvi",
    grid: { epsg: 32633, x: 677460, y: 5827780, size: 10, width: 2, height: 2, corners: { nw: [17.62, 52.57], ne: [17.6203, 52.57001], se: [17.62031, 52.56983], sw: [17.62001, 52.56982] } },
    values,
    sky: values.map((v) => (v === null ? "1" : "0")).join(""),
    inside: "1111",
    stats: { pixels: 4, clear: values.filter((v) => v !== null).length, mean: null, min: null, max: null, p2: 0.4, p98: 0.8 },
    ...over,
  };
}

describe("colour scales", () => {
  test("the field's own range is its 2nd to 98th percentile; the fixed one is the same for every field", () => {
    assert.deepEqual(rangeOf(layer([0.5]), "field"), [0.4, 0.8]);
    assert.deepEqual(rangeOf(layer([0.5]), "fixed"), fixedRange.ndvi);
    assert.deepEqual(rangeOf(layer([0.5], { index: "ndmi" }), "fixed"), [-0.2, 0.5]);
  });

  test("an even field is not stretched over noise: at least 0.1 wide around its middle", () => {
    const even = layer([0.7], { stats: { pixels: 4, clear: 4, mean: 0.7, min: 0.69, max: 0.72, p2: 0.69, p98: 0.71 } });
    const [lo, hi] = rangeOf(even, "field");
    assert.ok(Math.abs(hi - lo - 0.1) < 1e-9);
    assert.ok(Math.abs((lo + hi) / 2 - 0.7) < 1e-9);
  });

  test("a field with no clear pixel falls back to the fixed scale", () => {
    assert.deepEqual(rangeOf(layer([null], { stats: { pixels: 4, clear: 0, mean: null, min: null, max: null, p2: null, p98: null } }), "field"), fixedRange.ndvi);
  });

  test("colours run from the first stop to the last, and values beyond the range take the end colours", () => {
    const hex = (c: number[]) => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    assert.equal(hex(colorAt("ndvi", 0, [0, 1])), ramps.ndvi[0]);
    assert.equal(hex(colorAt("ndvi", 1, [0, 1])), ramps.ndvi.at(-1));
    assert.equal(hex(colorAt("ndvi", 0.5, [0, 1])), ramps.ndvi[2]);
    assert.equal(hex(colorAt("ndvi", -3, [0, 1])), ramps.ndvi[0]);
    assert.equal(hex(colorAt("ndmi", 9, [0, 1])), ramps.ndmi.at(-1));
  });
});

describe("the picture", () => {
  test("pixels with a value get their colour; hidden ones are grey and hatched; missing data outside the field is not drawn", () => {
    const l = layer([0.4, null, 0.8, null], { sky: "0104", inside: "1110" });
    const { rgba, hatch } = colorize(l, [0.4, 0.8]);
    assert.deepEqual([...rgba.slice(0, 4)], [0xa5, 0x00, 0x26, 255]);
    assert.deepEqual([...rgba.slice(8, 12)], [0x1a, 0x98, 0x50, 255]);
    assert.deepEqual([...rgba.slice(4, 8)], [0xb8, 0xb8, 0xb8, 255], "cloud: grey");
    assert.equal(rgba[15], 0, "no data outside the field: nothing");
    assert.deepEqual([...hatch], [0, 1, 0, 0]);
    assert.equal(hiddenPct(l), 50);
    assert.equal(hiddenPct(layer([], { stats: { pixels: 0, clear: 0, mean: null, min: null, max: null, p2: null, p98: null } })), 0);
  });

  test("the pixel under a tapped point, from the grid's corners", () => {
    const l = layer([0.1, 0.2, 0.3, 0.4]);
    const { nw, ne, se, sw } = l.grid.corners;
    const towards = (a: number[], b: number[], k: number) => [a[0]! + (b[0]! - a[0]!) * k, a[1]! + (b[1]! - a[1]!) * k];
    const middle = (p: number[], q: number[]) => towards(p, q, 0.5);
    // A quarter of the way along each side lands in the first row and column, three quarters in the second.
    const at = (u: number, v: number) => towards(towards(nw, ne, u), towards(sw, se, u), v);
    assert.equal(pixelAt(l, ...(at(0.25, 0.25) as [number, number])), 0);
    assert.equal(pixelAt(l, ...(at(0.75, 0.25) as [number, number])), 1);
    assert.equal(pixelAt(l, ...(at(0.25, 0.75) as [number, number])), 2);
    assert.equal(pixelAt(l, ...(at(0.75, 0.75) as [number, number])), 3);
    assert.equal(pixelAt(l, ...(middle(nw, [nw[0] - 0.001, nw[1] + 0.001]) as [number, number])), null, "outside the grid");
  });
});
