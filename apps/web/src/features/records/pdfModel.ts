import { locationText, type FieldCardDto, type ProtectionRecordDto, type TreatmentDto } from "@sierra/shared";
import { dayStr } from "../../core/format";
import { label, type TFn } from "../../core/i18n";
import { cropName } from "../fieldwork";
import { decimal, lpisLabel, periodText, plDay, rowCrop, type FarmInfo } from "./protection";

/** A table cell of a PDF; `missing` cells hold an item the record lacks and are tinted. */
export interface PdfCell {
  text: string;
  missing?: boolean;
}

export interface PdfTable {
  title?: string;
  head: string[];
  /** Column widths relative to each other. */
  widths: number[];
  body: PdfCell[][];
  /** Said instead of an empty table. */
  empty?: string;
}

/** What a PDF shows, worked out apart from drawing it, so it can be tested without a PDF library. */
export interface PdfModel {
  orientation: "landscape" | "portrait";
  /** Document properties: title and subject. */
  fileTitle: string;
  title: string;
  /** Under the title, in bold: the farm, or the field. */
  subtitle: string;
  /** Smaller lines under it. */
  lines: string[];
  /** Label and value pairs shown on the right of the header (landscape) or below it (portrait). */
  facts: [string, string][];
  tables: PdfTable[];
  /** After the tables. */
  note?: string;
  signature?: string;
  photos?: { fileId: string; caption: string }[];
  photosTitle?: string;
  /** Left of every page's footer. */
  footer: string;
  /** "Strona {page} z {pages}". */
  pageOf: string;
}

const dash = "—";
const cell = (text: string | number | null | undefined, missing = false): PdfCell => ({ text: text === null || text === undefined || text === "" ? dash : String(text), missing });

/** "4,5 ha", for the record (always Polish) and the field card (the user's language). */
const ha = (n: number | null, locale: string) => (n === null ? dash : `${new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(n)} ha`);

/** The plant protection record as a landscape A4 document for printing and inspections. Always in Polish. */
export function protectionPdfModel(record: ProtectionRecordDto, farm: FarmInfo, t: TFn, now: Date): PdfModel {
  const period = periodText(t, record);
  const generated = `${plDay(dayStr(now))} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const missing = (gap: string, row: { gaps: readonly string[] }) => row.gaps.includes(gap);
  const body = record.rows.map((r, i): PdfCell[] => [
    cell(i + 1),
    cell(`${plDay(r.date)}\n${r.startTime ?? dash}`, missing("startTime", r)),
    cell([r.fieldName + (r.fieldDeleted ? ` (${t("rec.fieldDeleted")})` : ""), locationText(r, lpisLabel(t)) || dash].join("\n"), missing("location", r)),
    cell(r.crop ? [rowCrop(t, r), r.eppoCode ?? ""].filter(Boolean).join("\n") : null, missing("crop", r)),
    cell(r.bbch, missing("bbch", r)),
    cell(r.productId ? `${r.productName}\n${t("rec.pdf.regNo")} ${r.registrationNo ?? dash}` : null, missing("product", r) || missing("registrationNo", r)),
    cell(r.dose === null ? null : `${decimal(r.dose, "pl")} ${r.unit ? t(`unit.${r.unit}`) : ""}/ha`),
    cell(decimal(r.areaHa, "pl")),
    cell(r.quantity === null ? null : `${decimal(r.quantity, "pl")} ${r.unit ? t(`unit.${r.unit}`) : ""}`),
    cell(r.waterLPerHa === null ? null : decimal(r.waterLPerHa, "pl")),
    cell(r.reason, missing("reason", r)),
    cell(r.performedByName),
  ]);
  return {
    orientation: "landscape",
    fileTitle: `${t("rec.title")} – ${farm.name} – ${period}`,
    title: t("rec.title"),
    subtitle: farm.name,
    lines: [farm.address ?? ""].filter(Boolean),
    facts: [
      [t("rec.pdf.period"), period],
      [t("rec.pdf.lines"), String(record.rows.length)],
      [t("rec.pdf.generated"), generated],
    ],
    tables: [
      {
        head: [t("rec.pdf.no"), t("rec.pdf.when"), t("rec.pdf.where"), t("rec.pdf.crop"), "BBCH", t("rec.pdf.product"), t("rec.pdf.dose"), t("rec.pdf.area"), t("rec.pdf.quantity"), t("rec.pdf.water"), t("rec.col.reason"), t("rec.col.performer")],
        widths: [8, 18, 44, 26, 11, 42, 17, 14, 15, 13, 40, 25],
        body,
        empty: t("rec.pdf.empty"),
      },
    ],
    note: t("rec.basis"),
    signature: t("rec.pdf.signature"),
    footer: `${t("rec.title")} · ${farm.name} · ${period}`,
    pageOf: t("rec.pdf.pageOf"),
  };
}

/** "Mustang Forte 195 SE: 0,8 l/ha (3,2 l)", one product per line. */
export function treatmentProductsText(t: TFn, locale: string, treatment: Pick<TreatmentDto, "products">) {
  return treatment.products.map((l) => `${l.productName}: ${decimal(l.dose, locale)} ${t(`unit.${l.unit}`)}/ha (${decimal(l.quantity, locale)} ${t(`unit.${l.unit}`)})`).join("\n");
}

/** A field's card for a season as a portrait A4 document, in the user's language. */
/**
 * Where the field card's area comes from: kept from the season when the field's land changed later, a boundary drawn
 * by hand, or the usual basis.
 */
export function cardAreaBasis(t: TFn, card: Pick<FieldCardDto, "season" | "field">) {
  const f = card.field;
  if (f.pastAreas.some((p) => p.season === card.season)) return t("card.areaKept");
  if (f.areaBasis === "boundary" && f.boundarySource === "manual") return t("fields.area.basis.drawn");
  return f.areaBasis ? t(`fields.area.basis.${f.areaBasis}`) : null;
}

export function fieldCardPdfModel(card: FieldCardDto, farm: FarmInfo, t: TFn, locale: string, people: Map<string, string>, now: Date, withPhotos: boolean): PdfModel {
  const crops = new Map(card.crops.map((c) => [c.id, c]));
  const day = (d: string | null) => (d ? new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(`${d}T12:00:00`)) : dash);
  const season = t("fieldwork.season", { year: card.season });
  const f = card.field;
  return {
    orientation: "portrait",
    fileTitle: `${t("card.title")} – ${f.name} – ${season}`,
    title: `${t("card.title")}: ${f.name}`,
    subtitle: farm.name,
    lines: [season, f.deleted ? t("card.deleted") : ""].filter(Boolean),
    facts: [
      [t("card.area"), f.areaHa === null ? dash : `${ha(f.areaHa, locale)}${cardAreaBasis(t, card) ? ` (${cardAreaBasis(t, card)})` : ""}`],
      [t("card.type"), label(t, "assetType", f.type)],
      [t("card.parcelsArea"), ha(f.parcelsAreaHa, locale)],
      [t("fields.soilClasses"), f.soilClasses.join(", ") || dash],
    ],
    tables: [
      ...(card.lpis.length
        ? [
            {
              title: t("card.lpis", { year: card.season }),
              head: [t("card.lpisDesignation"), t("card.lpisCrop"), t("card.lpisDeclared")],
              widths: [30, 70, 30],
              body: card.lpis.map((l) => [cell(l.designation), cell(l.cropName), cell(ha(l.declaredAreaHa, locale))]),
              empty: "",
            },
          ]
        : []),
      {
        title: t("card.parcels"),
        head: [t("card.parcelId"), t("card.precinct"), t("card.commune"), t("card.parcelArea"), t("fields.soilClasses")],
        widths: [40, 30, 30, 22, 30],
        body: card.parcels.map((p) => [cell(p.teryt), cell(p.precinct), cell(p.commune), cell(`${ha(p.areaHa, locale)}${p.areaSource === "computed" ? ` (${t("fields.area.computed")})` : ""}`), cell(p.soilClasses.join(", "))]),
        empty: t("card.noParcels"),
      },
      {
        title: t("card.crops"),
        head: [t("crops.crop"), t("card.variety"), t("card.role"), t("card.cropArea"), "EPPO"],
        widths: [40, 30, 30, 22, 18],
        body: card.crops.map((c) => [cell(cropName(t, c)), cell(c.variety), cell(t(`cropRole.${c.role}`)), cell(c.areaHa === null ? t("card.wholeField") : ha(c.areaHa, locale)), cell(c.eppoCode)]),
        empty: t("card.noCrops"),
      },
      {
        title: t("card.treatments"),
        head: [t("card.date"), t("card.kind"), t("card.treatedArea"), t("card.products"), "BBCH", t("card.details"), t("card.who")],
        widths: [17, 20, 15, 50, 10, 38, 22],
        body: card.treatments.map((x) => {
          const crop = x.cropId ? crops.get(x.cropId) : undefined;
          const details = [crop ? cropName(t, crop) : "", x.reason ? `${t("card.reason")}: ${x.reason}` : "", x.waterLPerHa ? `${t("card.water")}: ${decimal(x.waterLPerHa, locale)} l/ha` : "", x.notes ?? ""].filter(Boolean).join("\n");
          return [cell(`${day(x.date)}${x.startTime ? `\n${x.startTime}` : ""}`), cell(t(`treatmentKind.${x.kind}`)), cell(decimal(x.areaHa, locale)), cell(treatmentProductsText(t, locale, x)), cell(x.bbch), cell(details), cell(x.performedBy ? people.get(x.performedBy) : null)];
        }),
        empty: t("card.noTreatments"),
      },
      {
        title: t("card.yields"),
        head: [t("card.date"), t("card.output"), t("card.quantity"), t("card.perHa"), t("card.yieldArea"), t("card.moisture")],
        widths: [20, 30, 25, 25, 20, 20],
        body: card.yields.map((y) => {
          const unit = t(`yieldUnit.${y.unit}`);
          return [cell(day(y.date)), cell(t(`yieldOutput.${y.output}`)), cell(`${decimal(y.quantity, locale)} ${unit}`), cell(y.areaHa ? `${decimal(Math.round((y.quantity / y.areaHa) * 100) / 100, locale)} ${unit}/ha` : null), cell(decimal(y.areaHa, locale)), cell(y.moisturePct === null ? null : `${decimal(y.moisturePct, locale)}%`)];
        }),
        empty: t("card.noYields"),
      },
    ],
    photos: withPhotos ? card.photos.map((p) => ({ fileId: p.id, caption: day(p.createdAt.slice(0, 10)) })) : [],
    photosTitle: t("card.photos"),
    footer: `${t("card.title")} · ${f.name} · ${season} · ${farm.name}`,
    pageOf: t("rec.pdf.pageOf"),
    note: t("card.generated", { at: day(dayStr(now)) }),
  };
}
