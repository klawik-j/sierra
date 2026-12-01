import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AreaGeometry } from "@sierra/shared";
import { areaHa, areaM2, containsPoint, interiorPoint, mergeGeometries, parseWkt } from "../src/features/fields/geo.js";
import { fixture } from "./fields-geoportal-fake.js";

const wktOf = (name: string) => fixture(name).split("\n")[1].split("|")[6];
const square = (west: number, south: number, size = 0.001): AreaGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [west + size, south],
      [west + size, south + size],
      [west, south + size],
      [west, south],
    ],
  ],
});

describe("well-known text", () => {
  test("a polygon as ULDK sends it becomes GeoJSON, longitude first", () => {
    const g = parseWkt(wktOf("uldk-goslinowo-64.txt"));
    assert.equal(g.type, "Polygon");
    const ring = g.coordinates[0] as number[][];
    assert.equal(ring.length, 17);
    assert.deepEqual(ring[0], ring[ring.length - 1], "ring is closed");
    assert.deepEqual(ring[0], [17.6203445, 52.5677004], "rounded to 7 decimals (about 1 cm)");
  });

  test("holes and multi-polygons", () => {
    const holed = parseWkt("POLYGON((0 0,10 0,10 10,0 10,0 0),(2 2,4 2,4 4,2 4,2 2))");
    assert.equal(holed.type, "Polygon");
    assert.equal(holed.coordinates.length, 2);
    const multi = parseWkt("SRID=4326;MULTIPOLYGON(((0 0,1 0,1 1,0 0)),((5 5,6 5,6 6,5 5),(5.4 5.2,5.6 5.2,5.6 5.4,5.4 5.2)))");
    assert.equal(multi.type, "MultiPolygon");
    assert.equal(multi.coordinates.length, 2);
    assert.equal((multi.coordinates[1] as number[][][]).length, 2);
    assert.equal(parseWkt("MULTIPOLYGON(((0 0,1 0,1 1,0 0)))").type, "Polygon", "a single part is a plain polygon");
  });

  test("anything else is refused", () => {
    for (const bad of ["", "POINT(1 2)", "POLYGON((1 2,3 4))", "POLYGON((0 0,1 0,1 1,0 0); DROP TABLE", "POLYGON((0 0,400 0,1 1,0 0))", "brak wyników"]) {
      assert.throws(() => parseWkt(bad), bad);
    }
  });
});

describe("area", () => {
  test("is the ground area on the WGS84 ellipsoid", () => {
    // Reference values from the closed-form area of an ellipsoid zone between two parallels and two meridians.
    const field = areaM2(square(17, 52, 0.01));
    assert.ok(Math.abs(field - 764077.62) < 1, `0.01° cell at 52°N: ${field} m²`);
    const degree = areaM2(square(0, 0, 1)) / 1e6;
    // A sphere of mean radius, as general-purpose libraries use, would give 12 363.7 km² here.
    assert.ok(Math.abs(degree - 12308.46) < 0.05, `1° cell at the equator: ${degree} km²`);
  });

  test("a real parcel comes out close to its registered area", () => {
    // Goślinowo 64: 4.87 ha in the land register (KIEG, two decimals).
    assert.ok(Math.abs(areaHa(parseWkt(wktOf("uldk-goslinowo-64.txt"))) - 4.87) < 0.01);
  });

  test("holes are subtracted, parts are added, winding does not matter", () => {
    const outer = areaM2(square(17, 52, 0.01));
    const hole = areaM2(square(17.002, 52.002, 0.002));
    const holed: AreaGeometry = { type: "Polygon", coordinates: [square(17, 52, 0.01).coordinates[0] as number[][], square(17.002, 52.002, 0.002).coordinates[0] as number[][]] };
    assert.ok(Math.abs(areaM2(holed) - (outer - hole)) < 1);
    const reversed: AreaGeometry = { type: "Polygon", coordinates: [[...(square(17, 52, 0.01).coordinates[0] as number[][])].reverse()] };
    assert.ok(Math.abs(areaM2(reversed) - outer) < 1e-6);
    const two: AreaGeometry = { type: "MultiPolygon", coordinates: [square(17, 52).coordinates as number[][][], square(17.1, 52).coordinates as number[][][]] };
    assert.ok(Math.abs(areaM2(two) - 2 * areaM2(square(17, 52))) < 1);
  });
});

describe("interior point", () => {
  test("lies inside, also where the centroid does not", () => {
    // An L: the centre of its bounding box is in the notch.
    const l: AreaGeometry = { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 2], [2, 2], [2, 10], [0, 10], [0, 0]]] };
    assert.equal(containsPoint(l, [5, 5]), false);
    assert.equal(containsPoint(l, interiorPoint(l)), true);
    // A ring: the middle is a hole.
    const ring: AreaGeometry = { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[1, 1], [9, 1], [9, 9], [1, 9], [1, 1]]] };
    assert.equal(containsPoint(ring, [5, 5]), false);
    assert.equal(containsPoint(ring, interiorPoint(ring)), true);
    for (const name of ["uldk-goslinowo-64.txt", "uldk-goslinowo-69.txt", "uldk-muniakowice-500.txt"]) {
      const g = parseWkt(wktOf(name));
      assert.equal(containsPoint(g, interiorPoint(g)), true, name);
    }
  });
});

describe("merging", () => {
  test("neighbours dissolve into one outline, separate pieces stay separate", () => {
    assert.equal(mergeGeometries([]), null);
    assert.deepEqual(mergeGeometries([square(17, 52)]), square(17, 52));
    const joined = mergeGeometries([square(17, 52), square(17.001, 52)])!;
    assert.equal(joined.type, "Polygon");
    assert.ok(Math.abs(areaM2(joined) - 2 * areaM2(square(17, 52))) < 1);
    const apart = mergeGeometries([square(17, 52), square(17.01, 52)])!;
    assert.equal(apart.type, "MultiPolygon");
    assert.equal(apart.coordinates.length, 2);
  });

  test("two real neighbouring parcels become one field outline of the summed area", () => {
    const a = parseWkt(wktOf("uldk-goslinowo-64.txt"));
    const b = parseWkt(wktOf("uldk-goslinowo-69.txt"));
    const field = mergeGeometries([a, b])!;
    assert.equal(field.type, "Polygon");
    assert.equal(field.coordinates.length, 1, "no slivers left between them");
    assert.ok(Math.abs(areaM2(field) - (areaM2(a) + areaM2(b))) < 1);
  });
});
