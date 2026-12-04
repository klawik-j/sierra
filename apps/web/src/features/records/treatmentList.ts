import type { CropCode, CropDto, TreatmentDto, TreatmentKind, TreatmentStatus } from "@sierra/shared";
import type { TFn } from "../../core/i18n";
import { cropName } from "../fieldwork";
import type { Table } from "./files";

/** The filters of the treatment list; empty values mean all. `crop: "none"` is records without a crop. */
export interface TreatmentFilter {
  fieldId?: string;
  crop?: CropCode | "none";
  kind?: TreatmentKind;
  productId?: string;
  performedBy?: string;
  status?: TreatmentStatus;
  from?: string;
  to?: string;
}

export const filterKeys = ["fieldId", "crop", "kind", "productId", "performedBy", "status", "from", "to"] as const satisfies readonly (keyof TreatmentFilter)[];

/** The season's records that pass every filter, oldest first. */
export function filterTreatments(list: readonly TreatmentDto[], crops: readonly CropDto[], f: TreatmentFilter): TreatmentDto[] {
  const cropOf = new Map(crops.map((c) => [c.id, c]));
  return list
    .filter((x) => {
      const crop = x.cropId ? cropOf.get(x.cropId) : undefined;
      if (f.fieldId && x.fieldId !== f.fieldId) return false;
      if (f.crop && (f.crop === "none" ? !!crop : crop?.crop !== f.crop)) return false;
      if (f.kind && x.kind !== f.kind) return false;
      if (f.productId && !x.products.some((l) => l.productId === f.productId)) return false;
      if (f.performedBy && x.performedBy !== f.performedBy) return false;
      if (f.status && x.status !== f.status) return false;
      if (f.from && x.date < f.from) return false;
      if (f.to && x.date > f.to) return false;
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.fieldName.localeCompare(b.fieldName) || a.id.localeCompare(b.id));
}

/**
 * The records as a table: one row per product line (a record without products is one row), so a spreadsheet can sum
 * any product. With a product filter only that product's lines are listed. No prices.
 */
export function treatmentTable(list: readonly TreatmentDto[], crops: readonly CropDto[], t: TFn, names: { person: (id: string) => string | null; machine: (id: string) => string | null }, productId?: string): Table {
  const cropOf = new Map(crops.map((c) => [c.id, c]));
  const rows: Table["rows"] = [];
  for (const x of list) {
    const crop = x.cropId ? cropOf.get(x.cropId) : undefined;
    const base = [
      x.date,
      x.startTime,
      t(`treatmentStatus.${x.status}`),
      t(`treatmentKind.${x.kind}`),
      x.fieldName,
      crop ? cropName(t, crop) : null,
      x.season,
      x.areaHa,
    ];
    const tail = [x.bbch, x.waterLPerHa, x.reason, x.performedBy ? names.person(x.performedBy) : null, x.machineIds.map((m) => names.machine(m)).filter(Boolean).join(", ") || null, x.notes];
    const lines = x.products.filter((l) => !productId || l.productId === productId);
    if (!lines.length) rows.push([...base, null, null, null, null, null, ...tail]);
    for (const l of lines) rows.push([...base, l.productName, t(`productKind.${l.productKind}`), l.dose, `${t(`unit.${l.unit}`)}/ha`, l.quantity, ...tail]);
  }
  return {
    header: [
      t("list.col.date"),
      t("rec.col.startTime"),
      t("list.col.status"),
      t("list.col.kind"),
      t("rec.col.field"),
      t("rec.col.crop"),
      t("list.col.season"),
      t("rec.col.area"),
      t("list.col.product"),
      t("list.col.productKind"),
      t("rec.col.dose"),
      t("rec.col.doseUnit"),
      t("rec.col.quantity"),
      t("rec.col.bbch"),
      t("rec.col.water"),
      t("rec.col.reason"),
      t("rec.col.performer"),
      t("list.col.machines"),
      t("list.col.notes"),
    ],
    rows,
  };
}
