import * as clip from "polyclip-ts";
import type { AreaGeometry } from "./types";
import { areaM2, GEOMETRY_LIMITS, metresPerDegree, polygonsOf, tidyGeometry, type LonLat } from "./geometry";

/*
 * Cutting, merging and buffering outlines (polyclip-ts). Planar maths on longitude and latitude, which over the size of
 * a field is straight enough; areas are then measured on the ellipsoid by `areaM2`. Kept apart from geometry.ts so that
 * the web app loads the clipping library only on the screens that edit shapes.
 */

/** A shape could not be made; `code` is an API error code. */
export class GeometryError extends Error {
  constructor(readonly code: "split_line_misses" | "split_line_invalid" | "split_piece_too_small" | "geometry_failed") {
    super(code);
  }
}

type Multi = clip.Geom;

const toClip = (g: AreaGeometry): Multi => polygonsOf(g) as Multi;

function fromClip(result: [number, number][][][]): AreaGeometry | null {
  if (!result.length) return null;
  return tidyGeometry(result.length === 1 ? { type: "Polygon", coordinates: result[0]! } : { type: "MultiPolygon", coordinates: result });
}

function run(op: () => [number, number][][][]) {
  try {
    return op();
  } catch {
    throw new GeometryError("geometry_failed");
  }
}

/** One outline covering all of them; neighbours sharing an edge become one polygon. Null for an empty list. */
export function unionAreas(list: readonly AreaGeometry[]): AreaGeometry | null {
  if (!list.length) return null;
  const [first, ...rest] = list.map(toClip);
  return fromClip(run(() => clip.union(first!, ...rest)));
}

/** The part of `a` that is also in `b`. */
export const intersectAreas = (a: AreaGeometry, b: AreaGeometry) => fromClip(run(() => clip.intersection(toClip(a), toClip(b))));

/** `a` without everything in `cut`. */
export const subtractAreas = (a: AreaGeometry, cut: readonly AreaGeometry[]) => (cut.length ? fromClip(run(() => clip.difference(toClip(a), ...cut.map(toClip)))) : a);

/** True when the two share more than a point: an edge, or some area. */
export function areasTouch(a: AreaGeometry, b: AreaGeometry) {
  const merged = unionAreas([a, b]);
  return !!merged && polygonsOf(merged).length < polygonsOf(a).length + polygonsOf(b).length;
}

/** True when the fields form one piece of land: each touches another, so that their union joins them all. */
export function areasConnected(list: readonly AreaGeometry[]) {
  if (list.length < 2) return true;
  const reached = new Set([0]);
  const queue = [0];
  while (queue.length) {
    const i = queue.shift()!;
    list.forEach((g, j) => {
      if (!reached.has(j) && areasTouch(list[i]!, g)) {
        reached.add(j);
        queue.push(j);
      }
    });
  }
  return reached.size === list.length;
}

/** Hectares of the field's outline covered by its excluded areas (overlaps counted once). */
export function excludedAreaHa(boundary: AreaGeometry | null, exclusions: readonly AreaGeometry[]) {
  if (!boundary || !exclusions.length) return 0;
  const all = unionAreas(exclusions);
  const inside = all && intersectAreas(boundary, all);
  return inside ? Math.round(areaM2(inside)) / 1e4 : 0;
}

/** A local plane in metres around a point, good for the few kilometres of a field. */
function plane(origin: LonLat) {
  const m = metresPerDegree(origin[1]);
  return {
    to: (p: number[]): LonLat => [(p[0]! - origin[0]) * m.lon, (p[1]! - origin[1]) * m.lat],
    from: (p: number[]): [number, number] => [origin[0] + p[0]! / m.lon, origin[1] + p[1]! / m.lat],
  };
}

const CIRCLE_STEPS = 32;

/**
 * The strip of `widthM` metres on both sides of a line drawn on the map (along a ditch, a stream, a road), with round
 * ends; one point gives a circle (a pole, a well). Positions are WGS84 `[longitude, latitude]`.
 */
export function bufferLine(line: readonly LonLat[], widthM: number): AreaGeometry {
  if (!line.length || !(widthM > 0)) throw new GeometryError("geometry_failed");
  const p = plane(line[0]!);
  const pts = line.map(p.to);
  const shapes: [number, number][][][] = [];
  // A polygon of CIRCLE_STEPS corners with the area of the true circle.
  const radius = widthM * Math.sqrt((2 * Math.PI) / (CIRCLE_STEPS * Math.sin((2 * Math.PI) / CIRCLE_STEPS)));
  const circle = (c: LonLat) => {
    const ring: [number, number][] = [];
    for (let i = 0; i < CIRCLE_STEPS; i++) {
      const a = (2 * Math.PI * i) / CIRCLE_STEPS;
      ring.push(p.from([c[0] + radius * Math.cos(a), c[1] + radius * Math.sin(a)]));
    }
    ring.push(ring[0]!);
    shapes.push([ring]);
  };
  pts.forEach(circle);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b] = [pts[i]!, pts[i + 1]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!len) continue;
    const n = [(-(b[1] - a[1]) / len) * widthM, ((b[0] - a[0]) / len) * widthM];
    const ring = [
      [a[0] + n[0]!, a[1] + n[1]!],
      [a[0] - n[0]!, a[1] - n[1]!],
      [b[0] - n[0]!, b[1] - n[1]!],
      [b[0] + n[0]!, b[1] + n[1]!],
      [a[0] + n[0]!, a[1] + n[1]!],
    ].map(p.from);
    shapes.push([ring]);
  }
  const [first, ...rest] = shapes;
  const out = fromClip(run(() => clip.union(first!, ...rest)));
  if (!out) throw new GeometryError("geometry_failed");
  return out;
}

const segmentsCross = (a: number[], b: number[], c: number[], d: number[]) => {
  const o = (p: number[], q: number[], r: number[]) => Math.sign((q[0]! - p[0]!) * (r[1]! - p[1]!) - (q[1]! - p[1]!) * (r[0]! - p[0]!));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
};

/** Where the ray from `from` through `to` leaves the circle (centre `c`, radius `r`); `from` is inside it. */
function exitPoint(from: number[], to: number[], c: number[], r: number): [number, number] {
  const d = [to[0]! - from[0]!, to[1]! - from[1]!];
  const f = [from[0]! - c[0]!, from[1]! - c[1]!];
  const A = d[0]! ** 2 + d[1]! ** 2;
  const B = 2 * (f[0]! * d[0]! + f[1]! * d[1]!);
  const C = f[0]! ** 2 + f[1]! ** 2 - r * r;
  const t = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
  return [from[0]! + d[0]! * t, from[1]! + d[1]! * t];
}

/**
 * Cuts a field's outline along a line drawn across it. The line's ends are carried on in the direction they point
 * until they are clear of the field, so it need not start and end exactly outside. A line crossing a curved field
 * several times gives more than two pieces. A separate part of a multi-part field that the line misses stays whole and
 * goes with the nearest piece. The pieces come largest first, pieces of the same size west to east.
 *
 * Throws `split_line_invalid` for a line that crosses itself or leaves the field's surroundings and comes back,
 * `split_line_misses` when it does not cut the field in two, and `split_piece_too_small` for a sliver.
 */
export function splitArea(geometry: AreaGeometry, line: readonly LonLat[]): AreaGeometry[] {
  const pts = line.filter((p, i) => i === 0 || p[0] !== line[i - 1]![0] || p[1] !== line[i - 1]![1]);
  if (pts.length < 2) throw new GeometryError("split_line_invalid");

  // A circle around the field and the line; the cut is closed round the outside of it.
  const all = [...polygonsOf(geometry).flatMap((rings) => rings[0]!), ...pts];
  const xs = all.map((p) => p[0]!);
  const ys = all.map((p) => p[1]!);
  const c = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const r = Math.hypot(Math.max(...xs) - c[0]!, Math.max(...ys) - c[1]!) * 1.05 || 1e-6;
  const start = exitPoint(pts[1]!, pts[0]!, c, r);
  const end = exitPoint(pts[pts.length - 2]!, pts[pts.length - 1]!, c, r);
  const path: number[][] = [start, ...pts, end];
  for (let i = 0; i + 1 < path.length; i++) for (let j = i + 2; j + 1 < path.length; j++) if (segmentsCross(path[i]!, path[i + 1]!, path[j]!, path[j + 1]!)) throw new GeometryError("split_line_invalid");
  const angle = (p: number[]) => Math.atan2(p[1]! - c[1]!, p[0]! - c[0]!);
  // Out to a circle twice as wide, round it anticlockwise from the end back to the start, and in again.
  const R = 2 * r;
  const a0 = angle(end);
  let a1 = angle(start);
  while (a1 <= a0) a1 += 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(((a1 - a0) / (2 * Math.PI)) * 64));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    path.push([c[0]! + R * Math.cos(a), c[1]! + R * Math.sin(a)]);
  }
  path.push(start);
  const side = [path as [number, number][]];
  // Each separate part of the field is cut on its own: a part the line does not cross stays whole and goes with the
  // nearest piece, so a line through one part of a field split by a road does not break the other part off.
  const cut: number[][][][] = [];
  const whole: number[][][][] = [];
  for (const part of polygonsOf(geometry)) {
    const left = run(() => clip.intersection(part as clip.Geom, side));
    const right = run(() => clip.difference(part as clip.Geom, side));
    if (left.length && right.length) cut.push(...left, ...right);
    else whole.push(part);
  }
  if (cut.length < 2) throw new GeometryError("split_line_misses");
  const centre = (rings: number[][][]) => {
    const outer = rings[0]!;
    return [outer.reduce((s, p) => s + p[0]!, 0) / outer.length, outer.reduce((s, p) => s + p[1]!, 0) / outer.length];
  };
  const groups = cut.map((polygon) => [polygon]);
  for (const part of whole) {
    const c = centre(part);
    let best = 0;
    groups.forEach((g, i) => {
      const d = (x: number[][][][]) => Math.min(...x.map((poly) => Math.hypot(centre(poly)[0]! - c[0]!, centre(poly)[1]! - c[1]!)));
      if (d(g) < d(groups[best]!)) best = i;
    });
    groups[best]!.push(part);
  }
  const pieces = groups
    .map((polygons) => tidyGeometry(polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0]! } : { type: "MultiPolygon", coordinates: polygons }))
    .filter((g): g is AreaGeometry => !!g)
    .map((g) => ({ g, m2: areaM2(g), west: Math.min(...polygonsOf(g)[0]![0]!.map((p) => p[0]!)) }))
    // Pieces within a square metre of each other count as the same size and go west to east.
    .sort((a, b) => (Math.abs(b.m2 - a.m2) >= 1 ? b.m2 - a.m2 : a.west - b.west));
  if (pieces.length < 2) throw new GeometryError("split_line_misses");
  if (pieces.some((p) => p.m2 / 1e4 < GEOMETRY_LIMITS.field.minHa)) throw new GeometryError("split_piece_too_small");
  return pieces.map((p) => p.g);
}
