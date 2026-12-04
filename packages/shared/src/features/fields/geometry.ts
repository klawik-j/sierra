import type { AreaGeometry } from "./types";

/*
 * Geometry of land without a library: area on the ellipsoid, checks of a drawn outline, tidying. GeoJSON in WGS84,
 * positions `[longitude, latitude]`. Cutting, merging and buffers are in geometry-ops.ts, which needs a clipping library
 * and is loaded only where shapes are edited.
 */

export type LonLat = [number, number];
type Ring = number[][];

// WGS84 ellipsoid.
const SEMI_MAJOR = 6378137;
const E2 = 0.00669437999014;
const RAD = Math.PI / 180;

/** Where a boundary may lie: Poland, as far as Geoportal covers it. */
export const POLAND_BOUNDS = { west: 14, east: 24.2, south: 48.9, north: 54.9 } as const;

/** What a field's outline and an excluded area may be. */
export const GEOMETRY_LIMITS = {
  field: { minHa: 0.01, maxHa: 2000 },
  exclusion: { minHa: 0.0001, maxHa: 2000 },
  /** Positions in one outline; a field made of 200 cadastral parcels stays well under it. */
  maxPoints: 5000,
} as const;

/** Why an outline is refused. Each is an API error code too. */
export const geometryProblems = ["boundary_outside_poland", "boundary_self_intersects", "boundary_too_small", "boundary_too_large", "boundary_too_complex"] as const;
export type GeometryProblem = (typeof geometryProblems)[number];

export const polygonsOf = (g: AreaGeometry): Ring[][] => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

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
 * Good to about 0.01% for anything the size of a field; a plain sphere formula (`@turf/area`) is about 0.4% short in Poland.
 */
export function areaM2(geometry: AreaGeometry): number {
  let total = 0;
  for (const rings of polygonsOf(geometry)) {
    const outer = rings[0];
    if (!outer?.length) continue;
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

/** Hectares to four decimals (a square metre). */
export const areaHa = (geometry: AreaGeometry) => Math.round(areaM2(geometry)) / 1e4;

/** Metres per degree of longitude and of latitude at a latitude, on the ellipsoid. */
export function metresPerDegree(lat: number) {
  const s = Math.sin(lat * RAD);
  const w = Math.sqrt(1 - E2 * s * s);
  return { lon: (RAD * SEMI_MAJOR * Math.cos(lat * RAD)) / w, lat: (RAD * SEMI_MAJOR * (1 - E2)) / (w * w * w) };
}

/** Twice the signed area of a ring in degrees; positive when it runs anticlockwise. */
const signedArea = (ring: Ring) => {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) sum += ring[i]![0]! * ring[i + 1]![1]! - ring[i + 1]![0]! * ring[i]![1]!;
  return sum;
};

/** The ring running the asked way round: anticlockwise for an outer ring, clockwise for a hole (RFC 7946). */
export const orientRing = (ring: Ring, anticlockwise: boolean): Ring => (signedArea(ring) > 0 === anticlockwise ? ring : [...ring].reverse());

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/**
 * The outline as it is stored: positions rounded to about a millimetre, repeated positions dropped, rings closed and
 * turned the RFC 7946 way, rings too short to enclose anything and empty polygons left out. Null when nothing is left.
 */
export function tidyGeometry(geometry: AreaGeometry, digits = 8): AreaGeometry | null {
  const polygons: Ring[][] = [];
  for (const rings of polygonsOf(geometry)) {
    const kept: Ring[] = [];
    rings.forEach((ring, i) => {
      const out: Ring = [];
      for (const p of ring) {
        const q = [round(p[0]!, digits), round(p[1]!, digits)];
        const last = out[out.length - 1];
        if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
      }
      if (out.length > 1 && out[0]![0] === out[out.length - 1]![0] && out[0]![1] === out[out.length - 1]![1]) out.pop();
      if (out.length < 3) return;
      out.push([...out[0]!]);
      if (i === 0 || kept.length) kept.push(orientRing(out, i === 0));
    });
    if (kept.length) polygons.push(kept);
  }
  if (!polygons.length) return null;
  return polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0]! } : { type: "MultiPolygon", coordinates: polygons };
}

const orient = (a: number[], b: number[], c: number[]) => (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
const between = (a: number, b: number, x: number) => Math.min(a, b) <= x && x <= Math.max(a, b);
const onSegment = (a: number[], b: number[], p: number[]) => orient(a, b, p) === 0 && between(a[0]!, b[0]!, p[0]!) && between(a[1]!, b[1]!, p[1]!);

const samePoint = (p: number[], q: number[]) => p[0] === q[0] && p[1] === q[1];

interface Segment {
  a: number[];
  b: number[];
  ring: number;
  index: number;
  last: number;
  minX: number;
  maxX: number;
}

/** Two edges meeting at a corner that run back over each other (a spike with no width). */
function foldsBack(s: Segment, u: Segment) {
  if (orient(s.a, s.b, u.a) !== 0 || orient(s.a, s.b, u.b) !== 0) return false;
  const shared = samePoint(s.a, u.a) || samePoint(s.a, u.b) ? s.a : s.b;
  const otherOfU = samePoint(u.a, shared) ? u.b : u.a;
  const otherOfS = samePoint(s.a, shared) ? s.b : s.a;
  return onSegment(s.a, s.b, otherOfU) || onSegment(u.a, u.b, otherOfS);
}

/**
 * True when an outline crosses itself: two of its edges cross, or a corner lies on another edge of the same ring.
 * Rings may touch each other at a corner (a hole touching the edge, as merged parcels sometimes do).
 */
export function selfIntersects(geometry: AreaGeometry): boolean {
  const segments: Segment[] = [];
  let ringNo = 0;
  for (const rings of polygonsOf(geometry)) {
    for (const ring of rings) {
      const n = ring.length - 1;
      for (let i = 0; i < n; i++) {
        const a = ring[i]!;
        const b = ring[i + 1]!;
        segments.push({ a, b, ring: ringNo, index: i, last: n - 1, minX: Math.min(a[0]!, b[0]!), maxX: Math.max(a[0]!, b[0]!) });
      }
      ringNo++;
    }
  }
  segments.sort((s, t) => s.minX - t.minX);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    for (let j = i + 1; j < segments.length && segments[j]!.minX <= s.maxX; j++) {
      const u = segments[j]!;
      if (Math.max(s.a[1]!, s.b[1]!) < Math.min(u.a[1]!, u.b[1]!) || Math.max(u.a[1]!, u.b[1]!) < Math.min(s.a[1]!, s.b[1]!)) continue;
      const sameRing = s.ring === u.ring;
      const neighbours = sameRing && (Math.abs(s.index - u.index) === 1 || (s.index === 0 && u.index === u.last) || (u.index === 0 && s.index === s.last));
      const o1 = orient(s.a, s.b, u.a);
      const o2 = orient(s.a, s.b, u.b);
      const o3 = orient(u.a, u.b, s.a);
      const o4 = orient(u.a, u.b, s.b);
      if (o1 * o2 < 0 && o3 * o4 < 0) return true;
      if (!sameRing) continue;
      if (neighbours) {
        if (foldsBack(s, u)) return true;
        continue;
      }
      if (onSegment(s.a, s.b, u.a) || onSegment(s.a, s.b, u.b) || onSegment(u.a, u.b, s.a) || onSegment(u.a, u.b, s.b)) return true;
    }
  }
  return false;
}

/** Every position of the outline, rings included, in WGS84 degrees inside Poland. */
export const insidePoland = (geometry: AreaGeometry) =>
  polygonsOf(geometry).every((rings) => rings.every((ring) => ring.every((p) => p[0]! >= POLAND_BOUNDS.west && p[0]! <= POLAND_BOUNDS.east && p[1]! >= POLAND_BOUNDS.south && p[1]! <= POLAND_BOUNDS.north)));

export const pointCount = (geometry: AreaGeometry) => polygonsOf(geometry).reduce((n, rings) => n + rings.reduce((m, r) => m + r.length, 0), 0);

/** What is wrong with an outline to be saved as a field's boundary or an excluded area; null when it may be saved. */
export function geometryProblem(geometry: AreaGeometry, kind: "field" | "exclusion" = "field"): GeometryProblem | null {
  if (pointCount(geometry) > GEOMETRY_LIMITS.maxPoints) return "boundary_too_complex";
  if (!insidePoland(geometry)) return "boundary_outside_poland";
  if (selfIntersects(geometry)) return "boundary_self_intersects";
  const ha = areaM2(geometry) / 1e4;
  if (ha < GEOMETRY_LIMITS[kind].minHa) return "boundary_too_small";
  if (ha > GEOMETRY_LIMITS[kind].maxHa) return "boundary_too_large";
  return null;
}

/**
 * The area of a field to calculate with in a season. A past season keeps the area it had when the field's land last
 * changed (the boundary was redrawn, parcels added, the field split or merged); any other season takes today's.
 */
export function fieldAreaIn(land: { areaHa: number | null; pastAreas: readonly { season: number; areaHa: number }[] }, season: number): number | null {
  return land.pastAreas.find((p) => p.season === season)?.areaHa ?? land.areaHa;
}
