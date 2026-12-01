import { Ellipsis, Shovel, SprayCan, Sprout, Wheat, Package, type LucideIcon } from "lucide-react";
import { workSeason, type CropDto, type ProductKind, type TreatmentKind } from "@sierra/shared";
import type { TFn } from "../../core/i18n";
import { todayStr } from "../../core/format";

export const treatmentIcons: Record<TreatmentKind, LucideIcon> = {
  tillage: Shovel,
  sowing: Sprout,
  fertilizing: Package,
  spraying: SprayCan,
  harvest: Wheat,
  other: Ellipsis,
};

/** The season the farm is working towards today: from August on, next year's harvest. */
export const currentSeason = () => workSeason(todayStr());

/** Seasons to pick from: a few past ones, the current one and the next, plus any already in use. */
export function seasonChoices(extra: (number | undefined)[] = []) {
  const now = currentSeason();
  const years = new Set<number>([now + 1, now, now - 1, now - 2, now - 3, now - 4]);
  for (const y of extra) if (y) years.add(y);
  return [...years].sort((a, b) => b - a);
}

/** "Pszenica ozima", "Facelia" (the farm's own name for `other`), "Pszenica ozima (na paszę)". */
export function cropName(t: TFn, crop: Pick<CropDto, "crop" | "name">) {
  if (crop.crop === "other") return crop.name ?? t("crop.other");
  const base = t(`crop.${crop.crop}`);
  return crop.name ? `${base} (${crop.name})` : base;
}

/** Product kinds in the order a treatment of this kind most likely uses them. */
export function productOrder(kind: TreatmentKind): ProductKind[] {
  if (kind === "spraying") return ["plant_protection", "fertilizer", "other", "seed"];
  if (kind === "sowing") return ["seed", "fertilizer", "plant_protection", "other"];
  return ["fertilizer", "plant_protection", "seed", "other"];
}

/** "4,5" or "4.5" typed by a person -> 4.5; empty or not a number -> null. */
export function parseNumber(text: string) {
  const value = text.trim().replace(/\s/g, "").replace(",", ".");
  if (!value) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** A number for an input: no grouping, up to 4 decimals. */
export const inputNumber = (n: number | null | undefined, locale: string) => (n === null || n === undefined ? "" : new Intl.NumberFormat(locale, { maximumFractionDigits: 4, useGrouping: false }).format(n));
