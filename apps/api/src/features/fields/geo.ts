import { feature, featureCollection } from "@turf/helpers";
import union from "@turf/union";
import type { AreaGeometry } from "@sierra/shared";

/*
 * Geometry helpers for land boundaries. Everything is GeoJSON in WGS84 with positions as [longitude, latitude],
 * the form map libraries and raster tools take directly.
 */

type Position = [number, number];
type Ring = number[][];

// WGS84 ellipsoid.
const SEMI_MAJOR = 6378137;
const E2 = 0.00669437999014;
const RAD = Math.PI / 180;

/** About 1 cm on the ground; cadastral data is not more precise than that. */
const round7 = (n: number) => Math.round(n * 1e7) / 1e7;

function assertRing(ring: unknown): asserts ring is Ring {
  if (!Array.isArray(ring) || ring.length < 4) throw new Error("A polygon ring needs at least four positions");
  for (const p of ring) {
    if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error("Invalid position");
    if (Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90) throw new Error("Position is not longitude, latitude in degrees");
  }
}

/**
 * Well-known text as ULDK returns it — `SRID=4326;POLYGON((lon lat, …), (hole…))` or `MULTIPOLYGON(…)` — to GeoJSON.
 * Throws when the text is anything else.
 */
export function parseWkt(wkt: string): AreaGeometry {
  const text = wkt.trim().replace(/^SRID=\d+;/i, "");
  const match = /^(MULTIPOLYGON|POLYGON)\s*(\(.*\))$/is.exec(text);
  if (!match) throw new Error("Unsupported geometry");
  const body = match[2]!;
  if (/[^0-9eE+\-.,()\s]/.test(body)) throw new Error("Unexpected character in geometry");
  // "x y" (an optional third ordinate is dropped) -> [x,y]; parentheses -> brackets.
  const json = body
    .replace(/(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s+(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?:\s+-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)?/g, (_, x: string, y: string) => `[${round7(Number(x))},${round7(Number(y))}]`)
    .replace(/\(/g, "[")
    .replace(/\)/g, "]");
  const coordinates: unknown = JSON.parse(json);
  if (match[1]!.toUpperCase() === "POLYGON") {
    const rings = coordinates as Ring[];
    rings.forEach(assertRing);
    return { type: "Polygon", coordinates: rings };
  }
  const polygons = coordinates as Ring[][];
  if (!polygons.length) throw new Error("Empty geometry");
  for (const rings of polygons) rings.forEach(assertRing);
  return polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0]! } : { type: "MultiPolygon", coordinates: polygons };
}

const polygonsOf = (g: AreaGeometry): Ring[][] => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

/** ∮ (sin φ − sin φ0) dλ over one ring, in radians; its absolute value times M·N is the ring's area. */
function ringIntegral(ring: Ring, sin0: number) {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i]!;
    const b = ring[i + 1]!;
    sum += (b[0]! - a[0]!) * RAD * ((Math.sin(a[1]! * RAD) - sin0 + (Math.sin(b[1]! * RAD) - sin0)) / 2);
  }
  return Math.abs(sum);
}

/**
 * Ground area in square metres on the WGS84 ellipsoid.
 * Good to about 0.01% for anything the size of a field; a plain sphere formula is about 0.4% short in Poland.
 */
export function areaM2(geometry: AreaGeometry): number {
  let total = 0;
  for (const rings of polygonsOf(geometry)) {
    const outer = rings[0]!;
    const lat0 = outer.reduce((s, p) => s + p[1]!, 0) / outer.length;
    const sin0 = Math.sin(lat0 * RAD);
    const w = 1 - E2 * sin0 * sin0;
    // Product of the meridian and prime-vertical radii of curvature at the ring's latitude.
    const mn = (SEMI_MAJOR * SEMI_MAJOR * (1 - E2)) / (w * w);
    let area = ringIntegral(outer, sin0);
    for (const hole of rings.slice(1)) area -= ringIntegral(hole, sin0);
    total += Math.max(area, 0) * mn;
  }
  return total;
}

export const areaHa = (geometry: AreaGeometry) => Math.round(areaM2(geometry)) / 1e4;

/** Even-odd test of one polygon (outer ring and holes). */
function inPolygon(rings: Ring[], [x, y]: Position) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i] as Position;
      const [xj, yj] = ring[j] as Position;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

export const containsPoint = (geometry: AreaGeometry, point: Position) => polygonsOf(geometry).some((rings) => inPolygon(rings, point));

/**
 * A point that is certainly inside the area and as far from its sides as a few scan lines can find.
 * A centroid will not do: it falls outside L-shaped parcels and on the edge of thin ones.
 */
export function interiorPoint(geometry: AreaGeometry): Position {
  let best: { width: number; point: Position } | null = null;
  for (const rings of polygonsOf(geometry)) {
    const lats = rings[0]!.map((p) => p[1]!);
    const south = Math.min(...lats);
    const north = Math.max(...lats);
    for (const f of [0.5, 0.25, 0.75, 0.375, 0.625, 0.125, 0.875]) {
      const y = south + (north - south) * f;
      const crossings: number[] = [];
      for (const ring of rings) {
        for (let i = 0; i < ring.length - 1; i++) {
          const [x1, y1] = ring[i] as Position;
          const [x2, y2] = ring[i + 1] as Position;
          if (y1 > y !== y2 > y) crossings.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
        }
      }
      crossings.sort((a, b) => a - b);
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        const width = crossings[i + 1]! - crossings[i]!;
        if (!best || width > best.width) best = { width, point: [(crossings[i]! + crossings[i + 1]!) / 2, y] };
      }
    }
  }
  if (!best) throw new Error("Degenerate geometry");
  return best.point;
}

/**
 * One outline for several areas: neighbours are dissolved into a single polygon, separate pieces stay a multi-polygon.
 * Returns null for an empty list.
 */
export function mergeGeometries(geometries: AreaGeometry[]): AreaGeometry | null {
  if (!geometries.length) return null;
  if (geometries.length === 1) return geometries[0]!;
  try {
    const merged = union(featureCollection(geometries.map((g) => feature(g))));
    if (merged) return merged.geometry as AreaGeometry;
  } catch {
    // Fall through: an outline made of the separate pieces is still correct, only not dissolved.
  }
  return { type: "MultiPolygon", coordinates: geometries.flatMap(polygonsOf) };
}
