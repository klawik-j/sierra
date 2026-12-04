import { cropKey, cropAreaHa, fieldAreaIn, type AssetDto, type CropCode, type CropDto, type FieldDto } from "@sierra/shared";
import type { TFn } from "../../core/i18n";
import { cropColor, cropName } from "../fieldwork";

/** The seasons the grid shows around `center`: three back, it, two ahead. */
export const seasonWindow = (center: number, back = 3, ahead = 2) => Array.from({ length: back + ahead + 1 }, (_, i) => center - back + i);

/** One field of the grid: its crops by season, main crops first. */
export interface RotationRow {
  fieldId: string;
  name: string;
  /** The field's type: arable, meadow, ... */
  type: string;
  /** Today's area to calculate with. */
  areaHa: number | null;
  /** The areas past seasons keep (`FieldDto.pastAreas`); see `rowArea`. */
  pastAreas: FieldDto["pastAreas"];
  cells: Map<number, CropDto[]>;
}

/** The field's area in a season: the one a past season kept when the field's land changed, else today's. */
export const rowArea = (row: Pick<RotationRow, "areaHa" | "pastAreas">, season: number) => fieldAreaIn(row, season);

const byRole = (a: CropDto, b: CropDto) => Number(a.role !== "main") - Number(b.role !== "main") || a.createdAt.localeCompare(b.createdAt);

/** The farm's live fields in name order, each with its crops of every season (not only the shown ones). */
export function buildRows(assets: readonly AssetDto[], land: readonly FieldDto[], crops: readonly CropDto[], locale: string): RotationRow[] {
  const lands = new Map(land.map((l) => [l.assetId, l]));
  const rows = assets
    .filter((a) => a.kind === "field")
    .map((a): RotationRow => ({ fieldId: a.id, name: a.name, type: a.type, areaHa: lands.get(a.id)?.areaHa ?? null, pastAreas: lands.get(a.id)?.pastAreas ?? [], cells: new Map() }))
    .sort((a, b) => a.name.localeCompare(b.name, locale, { numeric: true }));
  const index = new Map(rows.map((r) => [r.fieldId, r]));
  for (const c of crops) {
    const row = index.get(c.fieldId);
    if (row) row.cells.set(c.season, [...(row.cells.get(c.season) ?? []), c]);
  }
  for (const row of rows) for (const list of row.cells.values()) list.sort(byRole);
  return rows;
}

/** The main crop a field grows in a season (the first one when it is split), else its catch crop. */
export const leadCrop = (row: RotationRow, season: number) => row.cells.get(season)?.[0] ?? null;

export const NO_CROP = "none";

/** What the grid can be narrowed to: a type of field, and a crop (or no crop) in the chosen season. */
export interface RotationFilter {
  type: string;
  crop: string;
}

export function filterRows(rows: readonly RotationRow[], season: number, filter: RotationFilter) {
  return rows.filter((r) => {
    if (filter.type && r.type !== filter.type) return false;
    if (!filter.crop) return true;
    const main = (r.cells.get(season) ?? []).filter((c) => c.role === "main");
    return filter.crop === NO_CROP ? main.length === 0 : main.some((c) => cropKey(c.crop, c.name) === filter.crop);
  });
}

/** One crop's share of a season: its area on the fields shown. */
export interface CropArea {
  key: string;
  crop: CropCode | null;
  name: string | null;
  label: string;
  color: string;
  areaHa: number;
  fields: number;
}

/**
 * Main crops of a season over the rows, biggest area first, then the fields with no main crop. A split field counts
 * each crop with its own area. Fields without an area count as fields only.
 */
export function seasonAreas(rows: readonly RotationRow[], season: number, t: TFn): CropArea[] {
  const crops = rows.flatMap((r) => r.cells.get(season) ?? []);
  const areaOf = new Map(rows.map((r) => [r.fieldId, rowArea(r, season)]));
  const groups = new Map<string, CropArea>();
  const empty: CropArea = { key: NO_CROP, crop: null, name: null, label: t("rotation.noCrop"), color: cropColor(null), areaHa: 0, fields: 0 };
  for (const r of rows) {
    const main = (r.cells.get(season) ?? []).filter((c) => c.role === "main");
    if (!main.length) {
      empty.areaHa += rowArea(r, season) ?? 0;
      empty.fields++;
    }
    for (const c of main) {
      const key = cropKey(c.crop, c.name);
      const g = groups.get(key) ?? { key, crop: c.crop, name: c.name, label: cropName(t, c), color: cropColor(c), areaHa: 0, fields: 0 };
      g.areaHa += cropAreaHa(c, crops, areaOf.get(c.fieldId) ?? null) ?? 0;
      g.fields++;
      groups.set(key, g);
    }
  }
  const list = [...groups.values()].sort((a, b) => b.areaHa - a.areaHa || a.label.localeCompare(b.label));
  return empty.fields ? [...list, empty] : list;
}

/** Rows in groups by their main crop of `season`, in the order of `seasonAreas`. */
export function groupRows(rows: readonly RotationRow[], season: number, t: TFn) {
  return seasonAreas(rows, season, t)
    .map((area) => ({
      area,
      rows: rows.filter((r) => {
        const lead = (r.cells.get(season) ?? []).find((c) => c.role === "main");
        return area.key === NO_CROP ? !lead : !!lead && cropKey(lead.crop, lead.name) === area.key;
      }),
    }))
    .filter((g) => g.rows.length);
}
