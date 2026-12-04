import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { areaHa, areaM2, fieldAreaIn, geometryProblem, orientRing, selfIntersects, tidyGeometry } from "../src/features/fields/geometry";
import { areasConnected, areasTouch, bufferLine, excludedAreaHa, GeometryError, intersectAreas, splitArea, subtractAreas, unionAreas } from "../src/features/fields/geometry-ops";
import { exclusionInput, fieldBoundaryInput, fieldMergeInput, fieldSplitInput } from "../src/features/fields/schemas";
import type { AreaGeometry } from "../src/features/fields/types";
import { issues, parsed } from "./helpers";

// Metres in degrees near 52.5° N.
const MX = 1 / 67_800;
const MY = 1 / 111_260;
const rect = (west: number, south: number, w: number, h: number): { type: "Polygon"; coordinates: number[][][] } => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [west + w * MX, south],
      [west + w * MX, south + h * MY],
      [west, south + h * MY],
      [west, south],
    ],
  ],
});
const W = 17.6;
const S = 52.5;
const near = (actual: number, expected: number, tolerance: number, what = "") => assert.ok(Math.abs(actual - expected) <= tolerance, `${what} ${actual} ≉ ${expected}`);
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err instanceof GeometryError ? err.code : String(err);
  }
  return null;
};

describe("area and checks", () => {
  test("area on the ellipsoid: a 1° cell at the equator and a field in Poland", () => {
    // Closed form for the WGS84 ellipsoid: 12 308 778 361 m² for the cell 0..1° × 0..1°.
    near(areaM2({ type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]] }), 12_308_778_361, 2_000_000);
    near(areaHa(rect(W, S, 300, 200)), 6, 0.05, "300 m × 200 m");
    const holed: AreaGeometry = { type: "Polygon", coordinates: [rect(W, S, 300, 200).coordinates[0]!, rect(W + 100 * MX, S + 50 * MY, 100, 100).coordinates[0]!] };
    near(areaHa(holed), 5, 0.05, "a hole of 1 ha");
  });

  test("a drawn shape is tidied: rounded, repeated points dropped, closed, turned the GeoJSON way", () => {
    const drawn: AreaGeometry = { type: "Polygon", coordinates: [[[W, S], [W, S + 0.001], [W, S + 0.001], [W + 0.001, S + 0.001], [W + 0.001, S + 0.0000000001]]] };
    const tidy = tidyGeometry(drawn)!;
    const ring = (tidy as { coordinates: number[][][] }).coordinates[0]!;
    assert.equal(ring.length, 5, "four corners and the closing one");
    assert.deepEqual(ring[0], ring[ring.length - 1]);
    assert.deepEqual(orientRing(ring, true), ring, "outer ring anticlockwise");
    assert.equal(tidyGeometry({ type: "Polygon", coordinates: [[[W, S], [W + 1, S], [W, S]]] }), null, "nothing to enclose");
  });

  test("crossing itself: a bow tie, a spike, a corner on another edge; holes may touch", () => {
    assert.equal(selfIntersects({ type: "Polygon", coordinates: [[[0, 0], [1, 1], [1, 0], [0, 1], [0, 0]]] }), true, "bow tie");
    assert.equal(selfIntersects({ type: "Polygon", coordinates: [[[0, 0], [2, 0], [2, 2], [1, 0], [0, 2], [0, 0]]] }), true, "a corner on the bottom edge");
    assert.equal(selfIntersects({ type: "Polygon", coordinates: [[[0, 0], [2, 0], [1, 0], [1, 1], [0, 0]]] }), true, "an edge folding back");
    assert.equal(selfIntersects(rect(W, S, 100, 100)), false);
    const touching: AreaGeometry = { type: "Polygon", coordinates: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]], [[0, 2], [2, 1], [2, 3], [0, 2]]] };
    assert.equal(selfIntersects(touching), false, "a hole touching the outline at a corner");
  });

  test("what may be saved", () => {
    assert.equal(geometryProblem(rect(W, S, 300, 200)), null);
    assert.equal(geometryProblem(rect(W, S, 9, 9)), "boundary_too_small", "under 0.01 ha for a field");
    assert.equal(geometryProblem(rect(W, S, 9, 9), "exclusion"), null, "a pole's square is fine to exclude");
    assert.equal(geometryProblem(rect(W, S, 5000, 5000)), "boundary_too_large");
    assert.equal(geometryProblem(rect(13.9, S, 300, 200)), "boundary_outside_poland");
    const many = Array.from({ length: 5001 }, (_, i) => [W + Math.cos(i) * 0.001, S + Math.sin(i) * 0.001]);
    assert.equal(geometryProblem({ type: "Polygon", coordinates: [[...many, many[0]!]] }), "boundary_too_complex");
  });

  test("the area a season keeps", () => {
    const land = { areaHa: 10, pastAreas: [{ season: 2025, areaHa: 12 }] };
    assert.deepEqual([fieldAreaIn(land, 2025), fieldAreaIn(land, 2026), fieldAreaIn(land, 2024)], [12, 10, 10]);
  });
});

describe("cutting and joining", () => {
  test("a straight line cuts a rectangle in two halves that join back exactly", () => {
    const field = rect(W, S, 400, 200);
    const pieces = splitArea(field, [
      [W + 200 * MX, S - 0.001],
      [W + 200 * MX, S + 0.003],
    ]);
    assert.equal(pieces.length, 2);
    for (const p of pieces) near(areaHa(p), areaHa(field) / 2, 0.001);
    assert.ok(Math.min(...(pieces[0] as { coordinates: number[][][] }).coordinates[0]!.map((p) => p[0]!)) < Math.min(...(pieces[1] as { coordinates: number[][][] }).coordinates[0]!.map((p) => p[0]!)), "same size: west first");
    const joined = unionAreas(pieces)!;
    assert.equal(joined.type, "Polygon", "the cut edges are the same, so the pieces dissolve");
    near(areaHa(joined), areaHa(field), 0.0001);
    assert.equal(areasTouch(pieces[0]!, pieces[1]!), true);
    assert.equal(areasConnected(pieces), true);
  });

  test("a bent line, a line drawn inside the field, a curved field cut in three", () => {
    const field = rect(W, S, 400, 200);
    const bent = splitArea(field, [
      [W + 100 * MX, S - 50 * MY],
      [W + 150 * MX, S + 100 * MY],
      [W + 100 * MX, S + 250 * MY],
    ]);
    assert.equal(bent.length, 2);
    assert.ok(areaHa(bent[0]!) > areaHa(bent[1]!), "largest first");
    // Drawn from edge to edge but stopping short: carried on in its direction.
    const inside = splitArea(field, [
      [W + 300 * MX, S + 20 * MY],
      [W + 300 * MX, S + 180 * MY],
    ]);
    assert.deepEqual(inside.map((p) => Math.round(areaHa(p) * 10) / 10), [6, 2]);
    const u: AreaGeometry = {
      type: "Polygon",
      coordinates: [[[W, S], [W + 300 * MX, S], [W + 300 * MX, S + 300 * MY], [W + 200 * MX, S + 300 * MY], [W + 200 * MX, S + 100 * MY], [W + 100 * MX, S + 100 * MY], [W + 100 * MX, S + 300 * MY], [W, S + 300 * MY], [W, S]]],
    };
    assert.equal(
      splitArea(u, [
        [W - 0.001, S + 200 * MY],
        [W + 0.006, S + 200 * MY],
      ]).length,
      3,
      "both arms of a U cut off",
    );
  });

  test("a field in two parts: only the part the line crosses is cut, the other goes with the nearest piece", () => {
    const west = rect(W, S, 200, 200);
    const east = rect(W + 300 * MX, S, 200, 200);
    const field: AreaGeometry = { type: "MultiPolygon", coordinates: [west.coordinates, east.coordinates] };
    assert.equal(codeOf(() => splitArea(field, [[W + 250 * MX, S - 0.001], [W + 250 * MX, S + 0.003]])), "split_line_misses", "between the parts");
    const pieces = splitArea(field, [
      [W + 100 * MX, S - 0.001],
      [W + 100 * MX, S + 0.003],
    ]);
    assert.equal(pieces.length, 2, "the eastern part is not broken off");
    near(areaHa(pieces[0]!), 6, 0.05, "the eastern half of the western part with the eastern part");
    assert.equal(pieces[0]!.type, "MultiPolygon");
    near(areaHa(pieces[1]!), 2, 0.05);
    near(areaHa(pieces[0]!) + areaHa(pieces[1]!), areaHa(field), 0.001);
  });

  test("lines that do not cut", () => {
    const field = rect(W, S, 400, 200);
    assert.equal(codeOf(() => splitArea(field, [[W + 0.1, S], [W + 0.1, S + 0.01]])), "split_line_misses");
    assert.equal(codeOf(() => splitArea(field, [[W, S]])), "split_line_invalid");
    assert.equal(codeOf(() => splitArea(field, [[W + 0.002, S - 0.001], [W + 0.002, S + 0.003], [W + 0.001, S + 0.003], [W + 0.003, S - 0.0005]])), "split_line_invalid", "crosses itself");
    assert.equal(codeOf(() => splitArea(field, [[W + 0.2 * MX, S - 0.001], [W + 0.2 * MX, S + 0.003]])), "split_piece_too_small");
  });

  test("intersections and differences", () => {
    const a = rect(W, S, 200, 200);
    const b = rect(W + 100 * MX, S, 200, 200);
    near(areaHa(intersectAreas(a, b)!), 2, 0.01);
    near(areaHa(subtractAreas(a, [b])!), 2, 0.01);
    assert.equal(intersectAreas(a, rect(W + 0.01, S, 10, 10)), null);
    assert.equal(areasTouch(a, rect(W + 0.01, S, 10, 10)), false);
    assert.equal(areasConnected([a, rect(W + 0.01, S, 10, 10)]), false);
    assert.equal(areasTouch(a, rect(W + 200 * MX, S + 200 * MY, 10, 10)), false, "a shared corner is not an edge");
  });
});

describe("buffers and the treatable area", () => {
  test("a strip along a line has round ends; one point is a circle", () => {
    const strip = bufferLine([[W, S], [W + 500 * MX, S]], 20);
    near(areaM2(strip), 500 * 40 + Math.PI * 400, 60, "500 m × 40 m plus two half circles");
    near(areaM2(bufferLine([[W, S]], 10)), Math.PI * 100, 2, "a pole");
    assert.equal(codeOf(() => bufferLine([], 10)), "geometry_failed");
  });

  test("only what lies on the field counts, overlaps once", () => {
    const field = rect(W, S, 400, 250);
    const along = bufferLine([[W, S], [W + 400 * MX, S]], 20);
    near(excludedAreaHa(field, [along]), 0.8, 0.01, "half the strip is outside the field");
    const pond = rect(W + 100 * MX, S, 50, 50);
    near(excludedAreaHa(field, [along, pond]), 0.8 + 0.25 - 0.1, 0.01, "the pond overlaps the strip by 50 × 20 m");
    assert.equal(excludedAreaHa(field, []), 0);
    assert.equal(excludedAreaHa(null, [pond]), 0);
  });
});

describe("inputs", () => {
  test("boundary, split, merge and exclusion bodies", () => {
    assert.ok(parsed(fieldBoundaryInput, { boundary: rect(W, S, 10, 10) }).boundary);
    assert.deepEqual(issues(fieldBoundaryInput, { boundary: { type: "Polygon", coordinates: [[[W, S], [W, S + 1], [W, S]]] } }), ["boundary.coordinates.0:too_small"]);
    assert.deepEqual(issues(fieldBoundaryInput, { boundary: { type: "Polygon", coordinates: [[[200, S], [W, S + 1], [W + 1, S], [200, S]]] } }), ["boundary.coordinates.0.0:custom", "boundary.coordinates.0.3:custom"]);
    assert.equal(parsed(fieldSplitInput, { line: [[W, S], [W, S + 1]], names: ["A", "B"] }).keep, 0);
    assert.deepEqual(issues(fieldSplitInput, { line: [[W, S]], names: ["A"] }), ["line:too_small", "names:too_small"]);
    assert.equal(parsed(fieldMergeInput, { fieldIds: ["a", "b"] }).name, null);
    assert.deepEqual(issues(exclusionInput, { name: "Rów", kind: "buffer", line: [[W, S]] }), ["widthM:custom"]);
    assert.deepEqual(issues(exclusionInput, { name: "Oczko", kind: "area" }), ["geometry:custom"]);
    assert.deepEqual(parsed(exclusionInput, { name: " Słup ", kind: "buffer", line: [[W, S]], widthM: 2 }), { name: "Słup", kind: "buffer", geometry: null, line: [[W, S]], widthM: 2 });
  });
});
