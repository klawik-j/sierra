import { locationText, recordGapSeverity, type ProtectionRecordDto, type ProtectionRowDto, type RecordGap } from "@sierra/shared";
import type { TFn } from "../../core/i18n";
import { cropName } from "../fieldwork";
import type { Table } from "./files";

export interface FarmInfo {
  name: string;
  address: string | null;
}

/** "20.04.2027": how Polish documents write a day. */
export const plDay = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;

/** "1,25" in Polish, "1.25" in English; at most four decimals. */
export const decimal = (n: number, locale: string) => new Intl.NumberFormat(locale, { maximumFractionDigits: 4 }).format(n);

/** The period a record covers: "01.01.2027 – 31.12.2027" or "sezon (zbiór) 2027". */
export function periodText(t: TFn, p: Pick<ProtectionRecordDto, "from" | "to" | "season">) {
  if (p.season !== null) return t("rec.periodSeason", { year: p.season });
  return `${plDay(p.from!)} – ${plDay(p.to!)}`;
}

/** The crop of a line: "Pszenica ozima", the farm's own name, or nothing. */
export const rowCrop = (t: TFn, row: Pick<ProtectionRowDto, "crop" | "cropName">) => (row.crop ? cropName(t, { crop: row.crop, name: row.cropName }) : "");

export const gapText = (t: TFn, gap: RecordGap) => t(`rec.gap.${gap}`);

/** What a line lacks, in words: "brak fazy BBCH, brak przyczyny zabiegu". Notes are left out unless asked for. */
export const gapsText = (t: TFn, row: Pick<ProtectionRowDto, "gaps">, withNotes = true) =>
  row.gaps
    .filter((g) => withNotes || recordGapSeverity[g] === "missing")
    .map((g) => gapText(t, g))
    .join(", ");

/** The dose unit: "l/ha". */
export const doseUnit = (t: TFn, row: Pick<ProtectionRowDto, "unit">) => (row.unit ? `${t(`unit.${row.unit}`)}/ha` : "");

/**
 * The plant protection record as a table: one column per item of the Annex to Implementing Reg. (EU) 2023/564 and of
 * art. 35 of the Polish act, then what Sierra knows besides (total quantity, spray liquid, who) and what is missing.
 * Days are ISO (YYYY-MM-DD), numbers are numbers: this is the machine-readable form.
 */
export function protectionTable(rows: readonly ProtectionRowDto[], t: TFn): Table {
  return {
    header: [
      t("rec.col.no"),
      t("rec.col.date"),
      t("rec.col.startTime"),
      t("rec.col.field"),
      t("rec.col.lpis"),
      t("rec.col.parcels"),
      t("rec.col.crop"),
      t("rec.col.eppo"),
      t("rec.col.bbch"),
      t("rec.col.product"),
      t("rec.col.registrationNo"),
      t("rec.col.dose"),
      t("rec.col.doseUnit"),
      t("rec.col.area"),
      t("rec.col.quantity"),
      t("rec.col.water"),
      t("rec.col.reason"),
      t("rec.col.performer"),
      t("rec.col.gaps"),
    ],
    rows: rows.map((r, i) => [
      i + 1,
      r.date,
      r.startTime,
      r.fieldName,
      r.lpis.join(", ") || null,
      r.parcels.map((p) => p.teryt).join(", ") || null,
      rowCrop(t, r) || null,
      r.eppoCode,
      r.bbch,
      r.productName,
      r.registrationNo,
      r.dose,
      doseUnit(t, r) || null,
      r.areaHa,
      r.quantity,
      r.waterLPerHa,
      r.reason,
      r.performedByName,
      gapsText(t, r) || null,
    ]),
  };
}

/** "działki rolne A, B (wniosek ARiMR 2027)": the location by the area-aid application's agricultural parcels. */
export const lpisLabel = (t: TFn) => (list: string, year: number) => t("rec.lpis", { list, year });

/** The farm and the period, for the second sheet of the spreadsheet. */
export function protectionInfo(record: ProtectionRecordDto, farm: FarmInfo, t: TFn, generatedAt: Date): Table {
  return {
    header: [t("rec.info.item"), t("rec.info.value")],
    rows: [
      [t("rec.info.document"), t("rec.title")],
      [t("rec.info.farm"), farm.name],
      [t("rec.info.address"), farm.address],
      [t("rec.info.period"), periodText(t, record)],
      [t("rec.info.lines"), record.rows.length],
      [t("rec.info.generated"), generatedAt.toISOString()],
      [t("rec.info.basis"), t("rec.basis")],
      [t("rec.info.source"), t("rec.source")],
    ],
  };
}

/**
 * The record as JSON for other software: stable English keys (format `sierra.plant-protection-record/1`), days ISO,
 * the crop by EPPO code, the location by the agricultural parcels of the season's application (when imported) and
 * the TERYT cadastral parcel identifiers.
 */
export function protectionJson(record: ProtectionRecordDto, farm: FarmInfo, t: TFn, generatedAt: Date) {
  return {
    format: "sierra.plant-protection-record/1",
    generatedAt: generatedAt.toISOString(),
    farm: { name: farm.name, address: farm.address },
    period: record.season !== null ? { season: record.season } : { from: record.from, to: record.to },
    records: record.rows.map((r) => ({
      date: r.date,
      startTime: r.startTime,
      field: {
        name: r.fieldName,
        deleted: r.fieldDeleted,
        agriculturalParcels: r.lpis,
        applicationYear: r.lpis.length ? r.season : null,
        cadastralParcels: r.parcels.map((p) => p.teryt),
        location: locationText(r, lpisLabel(t)) || null,
      },
      crop: r.crop ? { eppoCode: r.eppoCode, name: rowCrop(t, r) } : null,
      bbch: r.bbch,
      product: r.productId ? { name: r.productName, authorisationNumber: r.registrationNo } : null,
      dosePerHa: r.dose === null ? null : { value: r.dose, unit: doseUnit(t, r) },
      treatedAreaHa: r.areaHa,
      totalQuantity: r.quantity === null ? null : { value: r.quantity, unit: r.unit ? t(`unit.${r.unit}`) : null },
      sprayVolumeLPerHa: r.waterLPerHa,
      reason: r.reason,
      operator: r.performedByName,
      missing: r.gaps,
    })),
  };
}
