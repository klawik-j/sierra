import { tidyGeometry, type AreaGeometry, type LonLat } from "@sierra/shared";

/*
 * The state of a shape being drawn or edited on the map, with undo. No map library here: the map shows the state and
 * reports taps and drags; this file decides what they do. A polygon is held as parts (polygons) of rings (the outline
 * and its holes) of corners, without the closing corner GeoJSON repeats. A line is one part with one ring.
 */

/** Which corner: part, ring, index. */
export type CornerRef = [number, number, number];

export interface ShapeState {
  kind: "polygon" | "line";
  parts: LonLat[][][];
  /** A polygon still being drawn: taps add corners to its last ring until it is closed. A line is always open. */
  open: boolean;
  selected: CornerRef | null;
  /** Earlier versions, newest last. */
  history: { parts: LonLat[][][]; open: boolean }[];
}

const HISTORY = 100;

export function newShape(kind: "polygon" | "line", geometry?: AreaGeometry | null, line?: readonly LonLat[] | null): ShapeState {
  if (kind === "line") return { kind, parts: [[line ? line.map((p) => [p[0], p[1]] as LonLat) : []]], open: true, selected: null, history: [] };
  if (!geometry) return { kind, parts: [[[]]], open: true, selected: null, history: [] };
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const parts = polygons.map((rings) => rings.map((ring) => ring.slice(0, -1).map((p) => [p[0]!, p[1]!] as LonLat)));
  return { kind, parts, open: false, selected: null, history: [] };
}

const copy = (parts: LonLat[][][]) => parts.map((rings) => rings.map((ring) => ring.map((p) => [p[0], p[1]] as LonLat)));

function change(s: ShapeState, parts: LonLat[][][], open = s.open, selected: CornerRef | null = s.selected): ShapeState {
  return { ...s, parts, open, selected, history: [...s.history, { parts: s.parts, open: s.open }].slice(-HISTORY) };
}

/** The ring corners are added to while drawing. */
const drawingRing = (s: ShapeState): [number, number] => [s.parts.length - 1, s.parts[s.parts.length - 1]!.length - 1];

/** A tap on the map: a new corner at the end of the line, or of the outline being drawn. Ignored on a closed polygon. */
export function addCorner(s: ShapeState, p: LonLat): ShapeState {
  if (!s.open) return { ...s, selected: null };
  const [pi, ri] = drawingRing(s);
  const parts = copy(s.parts);
  parts[pi]![ri]!.push(p);
  return change(s, parts, s.open, null);
}

/** The outline being drawn is closed (it needs three corners). */
export function close(s: ShapeState): ShapeState {
  if (s.kind !== "polygon" || !s.open) return s;
  const [pi, ri] = drawingRing(s);
  if (s.parts[pi]![ri]!.length < 3) return s;
  return change(s, s.parts, false, null);
}

export const canClose = (s: ShapeState) => s.kind === "polygon" && s.open && s.parts.at(-1)!.at(-1)!.length >= 3;

export function moveCorner(s: ShapeState, [pi, ri, i]: CornerRef, p: LonLat): ShapeState {
  const parts = copy(s.parts);
  parts[pi]![ri]![i] = p;
  return change(s, parts, s.open, [pi, ri, i]);
}

/** A new corner after `i` (on a closed ring, between the last and the first when `i` is the last). */
export function insertCorner(s: ShapeState, [pi, ri, i]: CornerRef, p: LonLat): ShapeState {
  const parts = copy(s.parts);
  parts[pi]![ri]!.splice(i + 1, 0, p);
  return change(s, parts, s.open, [pi, ri, i + 1]);
}

/** Fewest corners a ring may be left with: a closed outline needs three, a line one (a point for a pole). */
const minCorners = (s: ShapeState) => (s.kind === "line" || s.open ? 0 : 3);

export const canRemove = (s: ShapeState) => !!s.selected && s.parts[s.selected[0]]![s.selected[1]]!.length > minCorners(s);

export function removeCorner(s: ShapeState): ShapeState {
  if (!canRemove(s)) return s;
  const [pi, ri, i] = s.selected!;
  const parts = copy(s.parts);
  parts[pi]![ri]!.splice(i, 1);
  return change(s, parts, s.open, null);
}

export const select = (s: ShapeState, ref: CornerRef | null): ShapeState => ({ ...s, selected: ref });

export const canUndo = (s: ShapeState) => s.history.length > 0;

export function undo(s: ShapeState): ShapeState {
  const last = s.history[s.history.length - 1];
  if (!last) return s;
  return { ...s, parts: last.parts, open: last.open, selected: null, history: s.history.slice(0, -1) };
}

/** Starts over with nothing drawn (undo brings the old shape back). */
export const clear = (s: ShapeState): ShapeState => change(s, [[[]]], true, null);

/** Starts again from another shape, e.g. the parcels' outline (undo brings the old one back). */
export const replaceWith = (s: ShapeState, geometry: AreaGeometry): ShapeState => {
  const fresh = newShape("polygon", geometry);
  return change(s, fresh.parts, false, null);
};

/** The polygon as GeoJSON, or null while it is still being drawn or has nothing to enclose. */
export function toGeometry(s: ShapeState): AreaGeometry | null {
  if (s.kind !== "polygon" || s.open) return null;
  const polygons = s.parts.map((rings) => rings.filter((r) => r.length >= 3).map((r) => [...r, r[0]!])).filter((rings) => rings.length);
  if (!polygons.length) return null;
  return tidyGeometry(polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0]! } : { type: "MultiPolygon", coordinates: polygons });
}

/** The corners of a line. */
export const toLine = (s: ShapeState): LonLat[] => s.parts[0]?.[0] ?? [];

export const cornerCount = (s: ShapeState) => s.parts.reduce((n, rings) => n + rings.reduce((m, r) => m + r.length, 0), 0);

/** A point on screen, in pixels. */
export interface Px {
  x: number;
  y: number;
}

/**
 * Where a dropped corner lands: on a corner of the given outlines (parcels, neighbouring fields) when one is within
 * `tolerance` pixels, else on their nearest edge when that is within it, else where it was dropped.
 */
export function snapPoint(p: Px, rings: readonly Px[][], tolerance: number): { point: Px; snapped: "corner" | "edge" | null } {
  let best: { d: number; point: Px } | null = null;
  for (const ring of rings) {
    for (const q of ring) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= tolerance && (!best || d < best.d)) best = { d, point: q };
    }
  }
  if (best) return { point: best.point, snapped: "corner" };
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[i + 1]!;
      const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      if (!len2) continue;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len2));
      const q = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= tolerance && (!best || d < best.d)) best = { d, point: q };
    }
  }
  return best ? { point: best.point, snapped: "edge" } : { point: p, snapped: null };
}
