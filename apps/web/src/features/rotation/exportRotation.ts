import { cropPlans, type CropDto, type PlanYield } from "@sierra/shared";
import { label, type TFn } from "../../core/i18n";
import { cropName } from "../fieldwork";
import type { Table } from "../records";
import { rowArea, type RotationRow } from "./grid";

const round = (n: number | null, digits = 2) => (n === null ? null : Math.round(n * 10 ** digits) / 10 ** digits);

/** A season's crops of one field as one line: "Pszenica ozima (Bogatka); międzyplon: Gorczyca". */
export function cellText(t: TFn, crops: readonly CropDto[], locale: string) {
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return crops
    .map((c) => {
      const name = c.variety ? `${cropName(t, c)} (${c.variety})` : cropName(t, c);
      const area = c.areaHa ? ` ${num.format(c.areaHa)} ha` : "";
      return c.role === "catch" ? `${t("rotation.catchShort")}: ${name}${area}` : `${name}${area}`;
    })
    .join("; ");
}

/** The grid as a table: a row per field, a column per season. */
export function rotationTable(t: TFn, locale: string, rows: readonly RotationRow[], seasons: readonly number[]): Table {
  return {
    header: [t("rotation.export.field"), t("rotation.export.type"), t("rotation.export.area"), ...seasons.map((s) => t("fieldwork.season", { year: s }))],
    rows: rows.map((r) => [r.name, label(t, "assetType", r.type), round(r.areaHa), ...seasons.map((s) => cellText(t, r.cells.get(s) ?? [], locale) || null)]),
  };
}

/**
 * Every crop of the shown seasons on its own line, with its area and the planned and recorded yield: what a
 * spreadsheet filters and adds up.
 */
export function cropsTable(t: TFn, rows: readonly RotationRow[], seasons: readonly number[], yields: readonly PlanYield[]): Table {
  const byId = new Map(rows.map((r) => [r.fieldId, r]));
  const crops = rows.flatMap((r) => seasons.flatMap((s) => r.cells.get(s) ?? []));
  // Each season with the areas it had.
  const plans = new Map(seasons.flatMap((s) => cropPlans(rows.flatMap((r) => r.cells.get(s) ?? []), yields, (id) => (byId.has(id) ? rowArea(byId.get(id)!, s) : null))).map((p) => [p.cropId, p]));
  return {
    header: [
      t("rotation.export.season"),
      t("rotation.export.field"),
      t("rotation.export.crop"),
      t("rotation.export.role"),
      t("rotation.export.variety"),
      t("rotation.export.cropArea"),
      t("rotation.export.unit"),
      t("rotation.export.plannedPerHa"),
      t("rotation.export.plannedTotal"),
      t("rotation.export.actualTotal"),
      t("rotation.export.actualPerHa"),
    ],
    rows: crops.map((c) => {
      const p = plans.get(c.id)!;
      return [
        c.season,
        c.fieldName,
        cropName(t, c),
        t(`cropRole.${c.role}`),
        c.variety,
        round(p.areaHa, 4),
        t(`yieldUnit.${p.unit}`),
        round(p.plannedPerHa),
        round(p.plannedTotal),
        round(p.actualTotal),
        round(p.actualPerHa),
      ];
    }),
  };
}
