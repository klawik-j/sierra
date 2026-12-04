import { useMemo } from "react";
import type { FieldCardDto, ProtectionRecordDto } from "@sierra/shared";
import { translator, useLocale } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useOrgApi } from "../../core/queries";
import { csv, fileSlug, mime, saveFile, type Table } from "./files";
import { fieldCardPdfModel, protectionPdfModel } from "./pdfModel";
import { protectionInfo, protectionJson, protectionTable } from "./protection";
import { xlsx } from "./xlsx";
import type { RecordPeriod } from "./period";

export type RecordFormat = "pdf" | "xlsx" | "csv" | "json";

/** The PDF renderer and its library, loaded on the first PDF only. */
const renderPdf = async (...args: Parameters<typeof import("./pdfDoc").renderPdf>) => (await import("./pdfDoc")).renderPdf(...args);

/** Starts loading the PDF renderer, so the first download does not wait for it. */
export const preloadPdf = () => void import("./pdfDoc").catch(() => undefined);

const periodSlug = (p: RecordPeriod) => (p.season !== null ? `sezon-${p.season}` : p.key.startsWith("year:") ? p.key.slice(5) : `${p.from}_${p.to}`);

/** Downloads of the records: built in the browser from what the screen already shows. */
export function useRecordFiles() {
  const { org, member } = useOrg();
  const { locale, t } = useLocale();
  const orgApi = useOrgApi();
  return useMemo(() => {
    const farm = { name: org.name, address: org.address };
    // The plant protection record is a document for the Polish authority: always in Polish.
    const pl = translator("pl");
    const image = async (fileId: string) => {
      const res = await fetch(orgApi.fileUrl(fileId, "thumb"));
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    };
    return {
      async protection(format: RecordFormat, record: ProtectionRecordDto, period: RecordPeriod) {
        const now = new Date();
        const name = fileSlug(pl("rec.fileName"), farm.name, periodSlug(period));
        if (format === "pdf") saveFile(`${name}.pdf`, await renderPdf(protectionPdfModel(record, farm, pl, now)), mime.pdf);
        else if (format === "xlsx") saveFile(`${name}.xlsx`, xlsx([{ name: pl("rec.sheet"), ...protectionTable(record.rows, pl) }, { name: pl("rec.info.sheet"), ...protectionInfo(record, farm, pl, now) }]), mime.xlsx);
        else if (format === "csv") saveFile(`${name}.csv`, csv(protectionTable(record.rows, pl), "pl"), mime.csv);
        else saveFile(`${name}.json`, JSON.stringify(protectionJson(record, farm, pl, now), null, 2), mime.json);
      },
      async fieldCard(card: FieldCardDto, withPhotos: boolean) {
        const people = new Map(card.treatments.flatMap((x) => (x.performedBy ? [[x.performedBy, member(x.performedBy)?.name ?? ""] as const] : [])));
        const model = fieldCardPdfModel(card, farm, t, locale, people, new Date(), withPhotos);
        saveFile(`${fileSlug(t("card.fileName"), card.field.name, card.season)}.pdf`, await renderPdf(model, image), mime.pdf);
      },
      treatments(format: "xlsx" | "csv", table: Table, season: number) {
        const name = fileSlug(t("list.fileName"), farm.name, season);
        if (format === "xlsx") saveFile(`${name}.xlsx`, xlsx([{ name: t("list.sheet"), ...table }]), mime.xlsx);
        else saveFile(`${name}.csv`, csv(table, locale), mime.csv);
      },
    };
  }, [org, member, locale, t, orgApi]);
}
