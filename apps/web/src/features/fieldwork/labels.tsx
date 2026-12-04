import { Ellipsis, Shovel, SprayCan, Sprout, Wheat, Package, type LucideIcon } from "lucide-react";
import { workSeason, type CropCode, type CropDto, type ProductKind, type TreatmentKind } from "@sierra/shared";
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

/** A colour per crop, for maps and legends: grain in golds, rapeseed yellow, maize orange, legumes and grass in greens. Readable on aerial photos. */
export const cropColors: Record<CropCode, string> = {
  winter_wheat: "#e0a526",
  spring_wheat: "#f2c94c",
  winter_barley: "#c9b458",
  spring_barley: "#e6d98a",
  winter_triticale: "#b8860b",
  spring_triticale: "#d4a84f",
  winter_rye: "#a0785a",
  oats: "#d9c9a3",
  cereal_mix: "#c7a56b",
  winter_rapeseed: "#ffe600",
  spring_rapeseed: "#fff27a",
  grain_maize: "#ff8c1a",
  silage_maize: "#f4a259",
  sugar_beet: "#c2408f",
  potatoes: "#8d5a3c",
  peas: "#5cb85c",
  faba_bean: "#3f8f4f",
  lupin: "#7b6fd6",
  soybean: "#9acd32",
  sunflower: "#f9a602",
  buckwheat: "#d98cb3",
  grass: "#2e9e5b",
  clover: "#6abf69",
  alfalfa: "#43a047",
  catch_crop: "#26a69a",
  fallow: "#9e9e9e",
  other: "#4f8fd6",
};

/** A field with no crop for the work in question. */
export const noCropColor = "#94a3b8";

/** The farm's own crops ("other") get one of these by their name, so each keeps its colour everywhere. */
const otherColors = ["#4f8fd6", "#8e6bbf", "#d96c6c", "#3fa7c9", "#b07d48", "#6f9a3b"];

const nameHash = (name: string) => [...name.trim().toLowerCase()].reduce((h, ch) => (h * 31 + ch.codePointAt(0)!) >>> 0, 7);

export const cropColor = (crop: (Pick<CropDto, "crop"> & { name?: string | null }) | null | undefined) =>
  !crop ? noCropColor : crop.crop === "other" && crop.name ? otherColors[nameHash(crop.name) % otherColors.length]! : cropColors[crop.crop];
