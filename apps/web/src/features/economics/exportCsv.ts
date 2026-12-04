import { reportCostKeys, type EconomicsReportDto, type ReportRowDto } from "@sierra/shared";
import type { TFn } from "../../core/i18n";
import { cropLabel, fieldLabel } from "./labels";

const name = (t: TFn, row: ReportRowDto) => (row.fieldId ? fieldLabel(t, row.fieldName ?? "", row.fieldDeleted) : row.crop ? cropLabel(t, row.crop, row.cropName) : t("economics.noCropRow"));

/**
 * The report as a spreadsheet: one row per field or crop, every figure in zł and the result per hectare. Polish
 * spreadsheets expect ";" and a decimal comma; English ones "," and a dot.
 */
export function reportCsv(report: EconomicsReportDto, by: "fields" | "crops", t: TFn, locale: string) {
  const sep = locale === "pl" ? ";" : ",";
  const num = (n: number | null) => (n === null ? "" : locale === "pl" ? String(n).replace(".", ",") : String(n));
  const zl = (grosze: number) => num(grosze / 100);
  const text = (s: string) => `"${s.replaceAll('"', '""')}"`;
  // One column per cost group the season has, direct and farm-wide share together; the totals keep them apart.
  const keys = reportCostKeys.filter((k) => report.totals.direct[k] || report.totals.overhead[k]);
  const header = [
    by === "fields" ? t("economics.field") : t("economics.crop"),
    t("economics.areaHa"),
    t("economics.line.sales"),
    t("economics.line.valuation"),
    t("economics.line.estimate"),
    t("economics.line.subsidies"),
    t("economics.line.otherRevenue"),
    t("economics.line.revenue"),
    ...keys.map((k) => `${t(`costKey.${k}`)}`),
    t("economics.line.direct"),
    t("economics.line.margin"),
    t("economics.line.overhead"),
    t("economics.line.result"),
    t("economics.resultPerHa"),
    t("economics.unpricedLines"),
  ];
  const line = (label: string, areaHa: number | null, b: ReportRowDto["breakdown"]) => [
    text(label),
    num(areaHa),
    zl(b.sales),
    zl(b.valuation),
    zl(b.estimate),
    zl(b.subsidies),
    zl(b.otherRevenue),
    zl(b.revenue),
    ...keys.map((k) => zl((b.direct[k] ?? 0) + (b.overhead[k] ?? 0))),
    zl(b.directTotal),
    zl(b.margin),
    zl(b.overheadTotal),
    zl(b.result),
    areaHa ? num(Math.round(b.result / areaHa) / 100) : "",
    String(b.unpriced),
  ];
  const rows = (by === "fields" ? report.fields : report.crops).map((r) => line(name(t, r), r.areaHa, r.breakdown));
  if (report.unassigned.revenue || report.unassigned.directTotal || report.unassigned.overheadTotal) rows.push(line(t("economics.unassigned"), null, report.unassigned));
  rows.push(line(t("economics.total"), report.spreadAreaHa || null, report.totals));
  return `\ufeff${[header.map(text), ...rows].map((r) => r.join(sep)).join("\r\n")}\r\n`;
}

/** Hands a text file to the browser as a download. */
export function download(fileName: string, content: string, type = "text/csv;charset=utf-8") {
  const blob = new Blob([content], { type });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  // Some browsers only start a download from a link that is in the page.
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
