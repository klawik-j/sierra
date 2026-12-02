import { useMemo } from "react";
import { cropKey, type CostDto, type CropCode, type CropDto, type RevenueDto } from "@sierra/shared";
import { useLocale, type TFn } from "../../core/i18n";
import { cropName } from "../fieldwork";

/** Money for people: "1 234,56 zł" from grosze. Per hectare is rounded to the grosz for display only; nothing adds it up. */
export function useMoney() {
  const { locale } = useLocale();
  return useMemo(() => {
    const zl = new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-GB", { style: "currency", currency: "PLN" });
    const price = new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-GB", { style: "currency", currency: "PLN", minimumFractionDigits: 2, maximumFractionDigits: 4 });
    return {
      zl: (grosze: number) => zl.format((grosze || 0) / 100),
      /** Per hectare, or null without an area. */
      perHa: (grosze: number, areaHa: number | null) => (areaHa ? zl.format((Math.round(grosze / areaHa) || 0) / 100) : null),
      /** A unit price from an amount and a quantity, to 4 decimals: "61,728 zł". */
      unitPrice: (grosze: number, quantity: number) => price.format(grosze / 100 / quantity),
    };
  }, [locale]);
}

/** A field's name as the report shows it; a deleted field says so. */
export const fieldLabel = (t: TFn, name: string, deleted: boolean) => (deleted ? t("economics.deletedField", { name }) : name);

/** A crop grown on several fields, as the report groups it: "Pszenica ozima", "Facelia". */
export const cropLabel = (t: TFn, crop: CropCode, name: string | null) => cropName(t, { crop, name: crop === "other" ? name : null });

/** The crops grown in a season, one entry per kind (as costs and sales across fields name them). */
export function seasonCrops(t: TFn, crops: CropDto[]) {
  const seen = new Map<string, { key: string; crop: CropCode; name: string | null; label: string }>();
  for (const c of crops) {
    const key = cropKey(c.crop, c.name);
    if (!seen.has(key)) seen.set(key, { key, crop: c.crop, name: c.crop === "other" ? c.name : null, label: cropLabel(t, c.crop, c.name) });
  }
  return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label, "pl"));
}

/** What a cost or revenue belongs to: "Pole za lasem · Pszenica ozima", "Wszystkie pola: Rzepak ozimy", "Całe gospodarstwo". */
export function targetLabel(t: TFn, e: Pick<CostDto | RevenueDto, "fieldName" | "fieldId" | "cropId" | "crop" | "cropName">, crops: CropDto[]) {
  if (e.fieldId) {
    const crop = crops.find((c) => c.id === e.cropId);
    return [e.fieldName, crop ? cropName(t, crop) : null].filter(Boolean).join(" · ");
  }
  if (e.crop) return t("economics.target.allFieldsOf", { crop: cropLabel(t, e.crop, e.cropName) });
  return t("economics.target.farm");
}
