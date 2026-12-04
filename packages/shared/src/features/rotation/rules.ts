import type { CropCode } from "../fieldwork";
import { cropAreaHa, type AreaCrop } from "./plans";

/*
 * Rotation hints: agronomic breaks between crops on one field, and the farm's arable land against the CAP rules of
 * GAEC 7 and the eco-scheme practice "Zróżnicowana struktura upraw". They are hints, never ARiMR's decision: Sierra
 * knows the farm's fields and crops, not its aid application. Sources and how the rules are read:
 * docs/FEATURE-RESEARCH.md §15.
 */

/**
 * A crop as GAEC 7 counts crops (rozp. MRiRW z 10.03.2023, Dz.U. 2025 poz. 1674, § 5 ust. 5–10): a botanical genus,
 * its winter and spring forms apart; a species in the cabbage and nightshade families; fallow as one crop; grasses and
 * other herbaceous forage as one. The farm's own crops ("other") are told apart by name.
 */
export const gaecCrops: Record<Exclude<CropCode, "other">, string> = {
  winter_wheat: "triticum:winter",
  spring_wheat: "triticum:spring",
  winter_barley: "hordeum:winter",
  spring_barley: "hordeum:spring",
  winter_triticale: "triticosecale:winter",
  spring_triticale: "triticosecale:spring",
  winter_rye: "secale:winter",
  oats: "avena:spring",
  cereal_mix: "cereal_mix",
  winter_rapeseed: "brassica_napus:winter",
  spring_rapeseed: "brassica_napus:spring",
  grain_maize: "zea",
  silage_maize: "zea",
  sugar_beet: "beta",
  potatoes: "solanum_tuberosum",
  peas: "pisum",
  faba_bean: "vicia",
  lupin: "lupinus",
  soybean: "glycine",
  sunflower: "helianthus",
  buckwheat: "fagopyrum",
  grass: "grass_forage",
  clover: "trifolium",
  alfalfa: "medicago",
  catch_crop: "catch_crop",
  fallow: "fallow",
};

export const gaecCrop = (c: { crop: CropCode; name: string | null }) => (c.crop === "other" ? `other:${(c.name ?? "").trim().toLowerCase()}` : gaecCrops[c.crop]);

/** Legumes, grasses and herbaceous forage, and fallow: left out of GAEC 7's rotation test (§ 5 ust. 3), and the crops of its 75% exemption (ust. 11). */
export const gaecExcluded: readonly CropCode[] = ["peas", "faba_bean", "lupin", "soybean", "clover", "alfalfa", "grass", "fallow"];

/** Perennial stands: a field under one for several seasons is one stand, not a crop grown again. */
const perennials: readonly CropCode[] = ["grass", "clover", "alfalfa"];

/**
 * The shortest break (whole seasons without the crop) the integrated production methodologies (IP, approved by
 * GIORiN) and the CDR guide recommend before a crop returns to the same field. Winter and spring rapeseed are one group.
 */
export const breakRules: readonly { group: string; crops: readonly CropCode[]; minBreak: number }[] = [
  { group: "rapeseed", crops: ["winter_rapeseed", "spring_rapeseed"], minBreak: 3 },
  { group: "sugar_beet", crops: ["sugar_beet"], minBreak: 3 },
  { group: "potatoes", crops: ["potatoes"], minBreak: 3 },
  { group: "peas", crops: ["peas"], minBreak: 3 },
  { group: "faba_bean", crops: ["faba_bean"], minBreak: 3 },
  { group: "lupin", crops: ["lupin"], minBreak: 4 },
  { group: "soybean", crops: ["soybean"], minBreak: 3 },
  { group: "sunflower", crops: ["sunflower"], minBreak: 3 },
  { group: "clover", crops: ["clover"], minBreak: 3 },
  { group: "alfalfa", crops: ["alfalfa"], minBreak: 3 },
  { group: "oats", crops: ["oats"], minBreak: 3 },
];

/** The same plant whatever its form, for "the same crop again": winter and spring wheat are both wheat. */
const species = (c: { crop: CropCode; name: string | null }) => {
  const key = gaecCrop(c);
  return key.startsWith("other:") ? key : key.split(":")[0]!;
};

/** The first claim year GAEC 7 counts main crops from (§ 5 ust. 1 pkt 2), and the most seasons in a row it allows. */
export const GAEC_FROM = 2023;
export const GAEC_MAX_RUN = 3;

export type RotationHint =
  /** The crop is back before the recommended break. `previous`: the season it last grew there. */
  | { kind: "break"; fieldId: string; season: number; crop: CropCode; name: string | null; previous: number; minBreak: number }
  /** Sugar beet straight after rapeseed: both host the beet cyst nematode (IP burak cukrowy). */
  | { kind: "beet_after_rapeseed"; fieldId: string; season: number; previous: number }
  /** The same plant again: `run` seasons in a row. */
  | { kind: "repeat"; fieldId: string; season: number; crop: CropCode; name: string | null; run: number }
  /** An arable field with the same main crop for more than three seasons counted from 2023 (GAEC 7, § 5 ust. 1 pkt 2). */
  | { kind: "gaec_repeat"; fieldId: string; season: number; crop: CropCode; name: string | null; run: number };

/** `warn`: a rule or a firm recommendation is broken; `info`: worth a look. */
export const hintLevel = (h: RotationHint): "warn" | "info" => (h.kind === "repeat" ? "info" : "warn");

/** What the rotation hints need of a field. `type` is the asset type: only `arable` land counts for the CAP rules. */
export interface RotationField {
  fieldId: string;
  type: string;
  areaHa: number | null;
}

/** A catch crop or undersown crop in the season or the one before makes the area count as rotated (§ 5 ust. 2). */
const hasCatch = (own: readonly AreaCrop[], season: number) => own.some((c) => c.role === "catch" && (c.season === season || c.season === season - 1));

/** Hints of one field over all its seasons, oldest first. Only main crops are compared. */
export function fieldHints(field: RotationField, crops: readonly AreaCrop[]): RotationHint[] {
  const own = crops.filter((c) => c.fieldId === field.fieldId);
  const main = (season: number) => own.filter((c) => c.season === season && c.role === "main");
  const seasons = [...new Set(own.filter((c) => c.role === "main").map((c) => c.season))].sort((a, b) => a - b);
  const hints: RotationHint[] = [];
  for (const season of seasons) {
    for (const c of main(season)) {
      // A perennial stand is judged once, in its first season.
      if (perennials.includes(c.crop) && main(season - 1).some((x) => x.crop === c.crop)) continue;
      const rule = breakRules.find((r) => r.crops.includes(c.crop));
      if (rule) {
        const previous = seasons.filter((s) => s < season && main(s).some((x) => rule.crops.includes(x.crop))).pop();
        if (previous !== undefined && season - previous - 1 < rule.minBreak) hints.push({ kind: "break", fieldId: field.fieldId, season, crop: c.crop, name: c.name, previous, minBreak: rule.minBreak });
      }
      if (c.crop === "sugar_beet" && main(season - 1).some((x) => x.crop === "winter_rapeseed" || x.crop === "spring_rapeseed")) hints.push({ kind: "beet_after_rapeseed", fieldId: field.fieldId, season, previous: season - 1 });

      const gaec = gaecCrop(c);
      let gaecRun = 0;
      for (let s = season; s >= GAEC_FROM && main(s).some((x) => gaecCrop(x) === gaec); s--) gaecRun++;
      const counts = field.type === "arable" && !gaecExcluded.includes(c.crop) && c.crop !== "catch_crop";
      if (counts && gaecRun > GAEC_MAX_RUN && !hasCatch(own, season)) {
        hints.push({ kind: "gaec_repeat", fieldId: field.fieldId, season, crop: c.crop, name: c.name, run: gaecRun });
        continue;
      }
      if (!rule && !perennials.includes(c.crop) && c.crop !== "fallow" && c.crop !== "catch_crop") {
        let run = 0;
        for (let s = season; main(s).some((x) => species(x) === species(c)); s--) run++;
        if (run >= 2) hints.push({ kind: "repeat", fieldId: field.fieldId, season, crop: c.crop, name: c.name, run });
      }
    }
  }
  return hints;
}

/** Hints of every field. */
export const rotationHints = (fields: readonly RotationField[], crops: readonly AreaCrop[]) => fields.flatMap((f) => fieldHints(f, crops));

/** Arable land of a season as the CAP rules see it: each main crop's hectares, by the GAEC 7 crop. */
function arableLand(fields: readonly RotationField[], crops: readonly AreaCrop[], season: number) {
  const arable = fields.filter((f) => f.type === "arable" && f.areaHa !== null && f.areaHa > 0);
  const arableHa = arable.reduce((sum, f) => sum + f.areaHa!, 0);
  const main = crops.filter((c) => c.role === "main" && (c.season === season || c.season === season - 1));
  const parts: { fieldId: string; crop: AreaCrop; ha: number }[] = [];
  let unknownHa = 0;
  for (const f of arable) {
    let covered = 0;
    for (const c of main.filter((x) => x.fieldId === f.fieldId && x.season === season)) {
      const ha = Math.max(0, Math.min(cropAreaHa(c, main, f.areaHa) ?? 0, f.areaHa! - covered));
      covered += ha;
      parts.push({ fieldId: f.fieldId, crop: c, ha });
    }
    unknownHa += Math.max(0, f.areaHa! - covered);
  }
  const knownHa = parts.reduce((sum, p) => sum + p.ha, 0);
  const byCrop = new Map<string, number>();
  for (const p of parts) byCrop.set(gaecCrop(p.crop), (byCrop.get(gaecCrop(p.crop)) ?? 0) + p.ha);
  const shares = [...byCrop.entries()].map(([key, ha]) => ({ key, ha, share: knownHa ? ha / knownHa : 0 })).sort((a, b) => b.ha - a.ha || a.key.localeCompare(b.key));
  return { arable, arableHa, parts, knownHa, unknownHa, shares, main };
}

export interface Gaec7Result {
  season: number;
  arableHa: number;
  /** Arable hectares with a main crop in the season, and without one (left out of every share). */
  knownHa: number;
  unknownHa: number;
  /** Why GAEC 7 does not apply: up to 10 ha of arable land, over 75% of it legumes, grass or fallow, or over 75% of the land grassland. */
  exempt: "small" | "grass_legumes_fallow" | "grassland" | null;
  rotation: {
    /** Hectares with another main crop than the season before (or a catch crop, § 5 ust. 2), of the hectares compared. */
    changedHa: number;
    comparedHa: number;
    share: number | null;
    /** At least 40% changed (§ 5 ust. 1 pkt 1). */
    changedOk: boolean;
    /** Fields with the same main crop for more than 3 seasons (§ 5 ust. 1 pkt 2). */
    repeatFieldIds: string[];
    ok: boolean;
  };
  /** The fallback when the rotation test fails (§ 5 ust. 4). */
  diversification: { crops: number; minCrops: number; mainShare: number; maxMainShare: number; twoShare: number; maxTwoShare: number | null; ok: boolean };
  ok: boolean;
}

/**
 * GAEC 7 (zmianowanie i dywersyfikacja upraw) for a season as the 2025–2026 rules read: the rotation test first, and
 * when it fails, the diversification test. Compares main crops; hectares are today's areas of the farm's arable fields.
 */
export function gaec7(fields: readonly RotationField[], crops: readonly AreaCrop[], season: number): Gaec7Result {
  const land = arableLand(fields, crops, season);
  const { arableHa, knownHa, shares } = land;
  const sum = (list: readonly { ha: number }[]) => list.reduce((total, p) => total + p.ha, 0);
  const farmland = fields.filter((f) => ["arable", "meadow", "pasture", "orchard"].includes(f.type) && f.areaHa);
  const farmlandHa = farmland.reduce((total, f) => total + f.areaHa!, 0);
  const grasslandHa = farmland.filter((f) => f.type === "meadow" || f.type === "pasture").reduce((total, f) => total + f.areaHa!, 0) + sum(land.parts.filter((p) => p.crop.crop === "grass"));
  const excludedHa = sum(land.parts.filter((p) => gaecExcluded.includes(p.crop.crop)));
  const exempt = arableHa <= 10 ? "small" : excludedHa / arableHa > 0.75 ? "grass_legumes_fallow" : farmlandHa > 0 && grasslandHa / farmlandHa > 0.75 ? "grassland" : null;

  let changedHa = 0;
  let comparedHa = 0;
  for (const p of land.parts) {
    if (gaecExcluded.includes(p.crop.crop)) continue;
    const before = land.main.filter((c) => c.fieldId === p.fieldId && c.season === season - 1);
    const catchCrop = hasCatch(
      crops.filter((c) => c.fieldId === p.fieldId),
      season,
    );
    if (!before.length && !catchCrop) continue;
    comparedHa += p.ha;
    if (catchCrop || !before.some((c) => gaecCrop(c) === gaecCrop(p.crop))) changedHa += p.ha;
  }
  const share = comparedHa ? changedHa / comparedHa : null;
  const changedOk = share === null || share >= 0.4;
  const repeatFieldIds = [...new Set(land.arable.flatMap((f) => fieldHints(f, crops).filter((h) => h.kind === "gaec_repeat" && h.season === season)).map((h) => h.fieldId))];

  const big = arableHa > 30;
  const mainShare = shares[0]?.share ?? 0;
  const twoShare = (shares[0]?.share ?? 0) + (shares[1]?.share ?? 0);
  const minCrops = big ? 3 : 2;
  const maxTwoShare = big ? 0.95 : null;
  const diversificationOk = shares.length >= minCrops && mainShare <= 0.75 && (maxTwoShare === null || twoShare <= maxTwoShare);
  const rotationOk = changedOk && repeatFieldIds.length === 0;
  return {
    season,
    arableHa,
    knownHa,
    unknownHa: land.unknownHa,
    exempt,
    rotation: { changedHa, comparedHa, share, changedOk, repeatFieldIds, ok: rotationOk },
    diversification: { crops: shares.length, minCrops, mainShare, maxMainShare: 0.75, twoShare, maxTwoShare, ok: diversificationOk },
    ok: exempt !== null || rotationOk || diversificationOk,
  };
}

/** Annex 5 of the eco-scheme regulation: crops good for soil organic matter (list 1), cereals (list 2), crops bad for it (list 3). */
export const soilImproving: readonly CropCode[] = ["peas", "faba_bean", "lupin", "soybean", "clover", "alfalfa", "grass"];
export const cerealCrops: readonly CropCode[] = ["winter_wheat", "spring_wheat", "winter_barley", "spring_barley", "winter_triticale", "spring_triticale", "winter_rye", "oats", "cereal_mix"];
export const soilDepleting: readonly CropCode[] = ["sugar_beet", "potatoes"];

export const ecoChecks = ["crops", "main", "small", "soilImproving", "cereals", "soilDepleting", "fallow"] as const;
export type EcoCheck = (typeof ecoChecks)[number];

export interface EcoDiversityResult {
  season: number;
  knownHa: number;
  unknownHa: number;
  crops: number;
  /** `value`: the count of crops, a share (0–1), or 1 when fallow is among the three largest. */
  checks: { check: EcoCheck; ok: boolean; value: number }[];
  ok: boolean;
}

/**
 * The eco-scheme practice "Zróżnicowana struktura upraw" (rozp. MRiRW z 13.03.2023, Dz.U. 2026 poz. 1570, § 8 and
 * Annex 2 pkt 5): at least 3 crops; the largest at most 65%; with 3 crops the smallest at least 10%, with more the ones
 * after the two largest at least 10% together; soil-improving crops at least 20%; cereals at most 65%; soil-depleting
 * crops at most 30%; no fallow among the three largest. Shares of the arable land with a main crop.
 */
export function ecoDiversity(fields: readonly RotationField[], crops: readonly AreaCrop[], season: number): EcoDiversityResult {
  const land = arableLand(fields, crops, season);
  const { shares, knownHa } = land;
  const shareOf = (codes: readonly CropCode[]) => (knownHa ? land.parts.filter((p) => codes.includes(p.crop.crop)).reduce((total, p) => total + p.ha, 0) / knownHa : 0);
  const n = shares.length;
  const small = n === 3 ? shares[2]!.share : shares.slice(2).reduce((total, s) => total + s.share, 0);
  const fallowTop = shares.slice(0, 3).some((s) => s.key === "fallow");
  const checks: EcoDiversityResult["checks"] = [
    { check: "crops", ok: n >= 3, value: n },
    { check: "main", ok: n > 0 && shares[0]!.share <= 0.65, value: shares[0]?.share ?? 0 },
    { check: "small", ok: n >= 3 && small >= 0.1, value: small },
    { check: "soilImproving", ok: shareOf(soilImproving) >= 0.2, value: shareOf(soilImproving) },
    { check: "cereals", ok: shareOf(cerealCrops) <= 0.65, value: shareOf(cerealCrops) },
    { check: "soilDepleting", ok: shareOf(soilDepleting) <= 0.3, value: shareOf(soilDepleting) },
    { check: "fallow", ok: !fallowTop, value: fallowTop ? 1 : 0 },
  ];
  return { season, knownHa, unknownHa: land.unknownHa, crops: n, checks, ok: knownHa > 0 && checks.every((c) => c.ok) };
}
