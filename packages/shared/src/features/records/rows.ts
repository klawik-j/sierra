import type { CropDto, TreatmentDto } from "../fieldwork";
import { recordGaps, recordGapSeverity, type RecordGap } from "./enums";
import type { ProtectionRowDto } from "./types";

/** What the plant protection record is built from: done treatments and what they refer to. */
export interface ProtectionSource {
  treatments: readonly TreatmentDto[];
  crops: readonly Pick<CropDto, "id" | "crop" | "name" | "eppoCode">[];
  fields: readonly { id: string; name: string; deleted: boolean; parcels: ProtectionRowDto["parcels"]; lpis?: readonly { season: number; designation: string }[] }[];
  /** The authorisation number of each product: the farm's own, else its register entry's. */
  products: readonly { id: string; registrationNo: string | null }[];
  people: readonly { id: string; name: string }[];
}

/** What a line lacks, in `recordGaps` order. */
export function rowGaps(row: Omit<ProtectionRowDto, "gaps">): RecordGap[] {
  const has: Record<RecordGap, boolean> = {
    product: !!row.productId,
    registrationNo: !row.productId || !!row.registrationNo?.trim(),
    startTime: !!row.startTime,
    crop: !!row.cropId,
    eppo: !row.cropId || !!row.eppoCode,
    bbch: row.bbch !== null,
    reason: !!row.reason?.trim(),
    location: row.lpis.length > 0 || row.parcels.length > 0,
  };
  return recordGaps.filter((g) => !has[g]);
}

/** Whether a line has every item the law asks for that the farm can give (a note such as a crop without an EPPO code does not count). */
export const rowComplete = (row: Pick<ProtectionRowDto, "gaps">) => row.gaps.every((g) => recordGapSeverity[g] !== "missing");

/**
 * The lines of the plant protection record: one per plant protection product of each done treatment, and one for a done
 * spraying without any (so it shows as incomplete). Plans are left out. Oldest first: day, start time, field, product.
 */
export function protectionRows(src: ProtectionSource): ProtectionRowDto[] {
  const crops = new Map(src.crops.map((c) => [c.id, c]));
  const fields = new Map(src.fields.map((f) => [f.id, f]));
  const numbers = new Map(src.products.map((p) => [p.id, p.registrationNo]));
  const names = new Map(src.people.map((p) => [p.id, p.name]));
  const rows: ProtectionRowDto[] = [];
  const done = src.treatments
    .filter((t) => t.status === "done")
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? "").localeCompare(b.startTime ?? "") || a.fieldName.localeCompare(b.fieldName, "pl") || a.id.localeCompare(b.id));
  for (const t of done) {
    const lines = t.products.filter((l) => l.productKind === "plant_protection");
    if (!lines.length && t.kind !== "spraying") continue;
    const crop = t.cropId ? crops.get(t.cropId) : undefined;
    const field = fields.get(t.fieldId);
    const base = {
      treatmentId: t.id,
      groupId: t.groupId,
      kind: t.kind,
      date: t.date,
      startTime: t.startTime,
      season: t.season,
      fieldId: t.fieldId,
      fieldName: field?.name ?? t.fieldName,
      fieldDeleted: field?.deleted ?? false,
      lpis: (field?.lpis ?? []).filter((l) => l.season === t.season).map((l) => l.designation),
      parcels: field?.parcels ?? [],
      cropId: crop ? t.cropId : null,
      crop: crop?.crop ?? null,
      cropName: crop?.name ?? null,
      eppoCode: crop?.eppoCode ?? null,
      bbch: t.bbch,
      areaHa: t.areaHa,
      reason: t.reason,
      performedBy: t.performedBy,
      performedByName: t.performedBy ? (names.get(t.performedBy) ?? null) : null,
      waterLPerHa: t.waterLPerHa,
      createdBy: t.createdBy,
    };
    const products = lines.length
      ? lines.map((l) => ({ productId: l.productId, productName: l.productName, registrationNo: numbers.get(l.productId) ?? null, dose: l.dose, unit: l.unit, quantity: l.quantity }))
      : [{ productId: null, productName: null, registrationNo: null, dose: null, unit: null, quantity: null }];
    for (const p of products) {
      const row = { ...base, ...p };
      rows.push({ ...row, gaps: rowGaps(row) });
    }
  }
  return rows;
}

export interface RecordSummary {
  /** Lines of the record. */
  rows: number;
  /** Treatments (records of a field) they come from. */
  treatments: number;
  fields: number;
  /** Lines missing an item the law asks for. */
  incomplete: number;
  /** Lines per gap. */
  gaps: Record<RecordGap, number>;
}

export function recordSummary(rows: readonly ProtectionRowDto[]): RecordSummary {
  const gaps = Object.fromEntries(recordGaps.map((g) => [g, 0])) as Record<RecordGap, number>;
  for (const r of rows) for (const g of r.gaps) gaps[g]++;
  return {
    rows: rows.length,
    treatments: new Set(rows.map((r) => r.treatmentId)).size,
    fields: new Set(rows.map((r) => r.fieldId)).size,
    incomplete: rows.filter((r) => !rowComplete(r)).length,
    gaps,
  };
}

/**
 * The location of a line as people read it: the parcel numbers grouped by precinct, each precinct with its TERYT
 * prefix, so every parcel can be found: "Goślinowo (300303_2.0006): 64, 69".
 */
export function parcelText(parcels: ProtectionRowDto["parcels"]): string {
  const groups = new Map<string, { name: string | null; numbers: string[] }>();
  for (const p of parcels) {
    const prefix = p.teryt.slice(0, p.teryt.lastIndexOf("."));
    const group = groups.get(prefix) ?? { name: p.precinct, numbers: [] };
    group.numbers.push(p.number);
    groups.set(prefix, group);
  }
  return [...groups].map(([prefix, g]) => `${g.name ? `${g.name} (${prefix})` : prefix}: ${g.numbers.join(", ")}`).join("; ");
}

/**
 * The location of a line as the record prints it: the agricultural parcels of the season's application when there are
 * any ("działki rolne A, B (wniosek 2027)" in the words `lpisLabel` gives), else the cadastral parcels (`parcelText`).
 */
export function locationText(row: Pick<ProtectionRowDto, "lpis" | "parcels" | "season">, lpisLabel: (designations: string, season: number) => string): string {
  return row.lpis.length ? lpisLabel(row.lpis.join(", "), row.season) : parcelText(row.parcels);
}

/** A calendar year as a period of the record. */
export const calendarYear = (year: number) => ({ from: `${year}-01-01`, to: `${year}-12-31` });

/** The days of a season (harvest year) that photos and satellite images of it come from: 1 August before to 31 October. */
export const seasonWindow = (season: number) => ({ from: `${season - 1}-08-01`, to: `${season}-10-31` });
