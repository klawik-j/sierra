import type { AreaGeometry } from "../fields";
import { areaM2, polygonsOf } from "../fields";
import { intersectAreas, unionAreas } from "../fields";
import type { LpisChange } from "./enums";

/*
 * Which field a declared parcel is, by how much of it they share, and what changed between two imports of the same
 * season's application. Uses the clipping library, so only the API imports this module.
 */

/** A parcel and a field are the same land when they share this much of either one's area. */
export const LPIS_MATCH_SHARE = 0.8;

export interface LpisOverlap {
  fieldId: string;
  overlapHa: number;
  /** Of the declared parcel's area, 0–1. */
  shareOfParcel: number;
  /** Of the field's outline, 0–1. */
  shareOfField: number;
}

type Box = [number, number, number, number];

function boxOf(g: AreaGeometry): Box {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const rings of polygonsOf(g))
    for (const [x, y] of rings[0] ?? []) {
      box[0] = Math.min(box[0], x!);
      box[1] = Math.min(box[1], y!);
      box[2] = Math.max(box[2], x!);
      box[3] = Math.max(box[3], y!);
    }
  return box;
}

const boxesMeet = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** The fields the parcel lies on, most shared land first (only those sharing at least a square metre). */
export function lpisOverlaps(parcel: AreaGeometry, fields: readonly { id: string; boundary: AreaGeometry | null }[]): LpisOverlap[] {
  const own = areaM2(parcel);
  if (own <= 0) return [];
  const box = boxOf(parcel);
  const out: LpisOverlap[] = [];
  for (const f of fields) {
    if (!f.boundary || !boxesMeet(box, boxOf(f.boundary))) continue;
    let common: AreaGeometry | null;
    try {
      common = intersectAreas(parcel, f.boundary);
    } catch {
      continue;
    }
    const shared = common ? areaM2(common) : 0;
    if (shared < 1) continue;
    const fieldArea = areaM2(f.boundary);
    out.push({ fieldId: f.id, overlapHa: round(shared / 1e4, 4), shareOfParcel: round(Math.min(1, shared / own), 4), shareOfField: round(Math.min(1, shared / fieldArea), 4) });
  }
  return out.sort((a, b) => b.overlapHa - a.overlapHa || a.fieldId.localeCompare(b.fieldId));
}

export const isLpisMatch = (o: Pick<LpisOverlap, "shareOfParcel" | "shareOfField">) => Math.max(o.shareOfParcel, o.shareOfField) >= LPIS_MATCH_SHARE;

/** The field to suggest: the one sharing the most land, when that is enough to call it the same land. */
export function suggestedField(overlaps: readonly LpisOverlap[]): string | null {
  const best = overlaps[0];
  return best && isLpisMatch(best) ? best.fieldId : null;
}

/** Two outlines are the same shape when what they do not share is under half a percent of both together. */
function sameShape(a: AreaGeometry, b: AreaGeometry) {
  try {
    const both = unionAreas([a, b]);
    const common = intersectAreas(a, b);
    if (!both) return true;
    const total = areaM2(both);
    return total <= 0 || (total - (common ? areaM2(common) : 0)) / total < 0.005;
  } catch {
    return false;
  }
}

const sameText = (a: string | null, b: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export interface LpisComparable {
  cropName: string | null;
  cropCode: string | null;
  declaredAreaHa: number | null;
  geometry: AreaGeometry | null;
}

/** What differs between the parcel as stored and as in a newer file of the same application. */
export function lpisChanges(before: LpisComparable, after: LpisComparable): LpisChange[] {
  const out: LpisChange[] = [];
  if (!sameText(before.cropName, after.cropName) || !sameText(before.cropCode, after.cropCode)) out.push("crop");
  if (Math.abs((before.declaredAreaHa ?? -1) - (after.declaredAreaHa ?? -1)) > 0.00005) out.push("area");
  if (!before.geometry !== !after.geometry || (before.geometry && after.geometry && !sameShape(before.geometry, after.geometry))) out.push("shape");
  return out;
}
