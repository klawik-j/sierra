import { doseInUnit, foldText, registerStatusAt, registerUseUntil, type ProductUnit, type RegisterDoseUnit, type RegisterEntryDto, type RegisterStatus, type RegisterUseDto } from "../products";
import type { CropCode } from "./enums";

const cereals = ["zboża"];
const winterCereals = [...cereals, "zboża ozime"];
const springCereals = [...cereals, "zboża jare"];

/**
 * The register's crop names (słownik upraw, as its uses write them) that cover each crop of Sierra's list. A name
 * without a form ("pszenica", "rzepak", "zboża") covers both the winter and the spring crop; "pszenica ozima" only the
 * winter one. Durum, spelt and other wheats are separate crops in the register and are not common wheat. Empty: the
 * crop is not one the register names (a catch crop, "other"), so its uses cannot be checked.
 */
export const cropRegisterNames: Record<CropCode, readonly string[]> = {
  winter_wheat: ["pszenica ozima", "pszenica", ...winterCereals],
  spring_wheat: ["pszenica jara", "pszenica", ...springCereals],
  winter_barley: ["jęczmień ozimy", "jęczmień", ...winterCereals],
  spring_barley: ["jęczmień jary", "jęczmień", ...springCereals],
  winter_triticale: ["pszenżyto ozime", "pszenżyto", ...winterCereals],
  spring_triticale: ["pszenżyto jare", "pszenżyto", ...springCereals],
  winter_rye: ["żyto ozime", "żyto", ...winterCereals],
  oats: ["owies", "owies siewny", "owies jary", "owies ozimy", ...cereals],
  cereal_mix: ["mieszanki zbożowe", "mieszanki zbożowe - mieszanka jęczmienia jarego z owsem", ...cereals],
  winter_rapeseed: ["rzepak ozimy", "rzepak"],
  spring_rapeseed: ["rzepak jary", "rzepak"],
  grain_maize: ["kukurydza"],
  silage_maize: ["kukurydza", "kukurydza paszowa"],
  sugar_beet: ["burak cukrowy"],
  potatoes: ["ziemniak"],
  peas: ["groch", "groch siewny", "groch pastewny", "groch zwyczajny siewny", "groch zwyczajny pastewny", "groch siewny pastewny", "groch zwyczajny polny", "groch na suche nasiona", "groch jadalny", "groch jadalny na suche nasiona"],
  faba_bean: ["bobik"],
  lupin: ["łubin", "łubin biały", "łubin żółty", "łubin wąskolistny"],
  soybean: ["soja", "soja uprawiane na suche nasiona"],
  sunflower: ["słonecznik"],
  buckwheat: ["gryka"],
  grass: ["trawy", "trawy nasienne", "plantacje nasienne traw", "plantacje traw nasiennych", "użytki zielone", "łąki", "pastwiska"],
  clover: ["koniczyna", "koniczyna czerwona", "koniczyna biała", "koniczyna krwistoczerwona (inkarnatka)", "koniczyna perska"],
  alfalfa: ["lucerna", "lucerna siewna"],
  catch_crop: [],
  fallow: ["ugory", "likwidacja ugorów"],
  other: [],
};

const folded = new Map<CropCode, Set<string>>();
const namesOf = (crop: CropCode) => {
  let set = folded.get(crop);
  if (!set) folded.set(crop, (set = new Set(cropRegisterNames[crop].map(foldText))));
  return set;
};

/** The register's comma-separated crops of a use, each folded for comparison. */
const useCrops = (use: Pick<RegisterUseDto, "crops">) => use.crops.split(",").map((c) => foldText(c.trim()));

/** The label's uses on a crop of Sierra's list; null when the crop cannot be matched to the register. */
export function usesForCrop<U extends Pick<RegisterUseDto, "crops">>(uses: readonly U[], crop: CropCode): U[] | null {
  const names = namesOf(crop);
  if (!names.size) return null;
  return uses.filter((u) => useCrops(u).some((c) => names.has(c)));
}

/** A reason to look at the label before spraying. None of them blocks saving: the label is the farmer's to read. */
export type LabelIssue =
  /** Past the use-up date (or out of the register) on the treatment's day. */
  | { kind: "status"; status: Extract<RegisterStatus, "expired" | "withdrawn">; until: string | null }
  /** Still allowed, but its authorisation has ended: sold until / used until the day given. */
  | { kind: "ending"; status: Extract<RegisterStatus, "sale_off" | "use_up">; until: string | null }
  /** The label has no use on this crop. */
  | { kind: "crop"; crop: CropCode }
  /** The dose is above the label's highest for this crop; `crop` null: above the highest of any use on the label. */
  | { kind: "dose"; crop: CropCode | null; max: number; unit: RegisterDoseUnit };

/**
 * The highest dose of a set of uses, or null when any of them gives none (it may allow more) or they cannot be compared.
 */
export function highestDose(uses: readonly Pick<RegisterUseDto, "maxDose" | "doseUnit">[]): { max: number; unit: RegisterDoseUnit } | null {
  let top: { max: number; unit: RegisterDoseUnit } | null = null;
  for (const u of uses) {
    if (u.maxDose === null || !u.doseUnit) return null;
    if (!top) {
      top = { max: u.maxDose, unit: u.doseUnit };
      continue;
    }
    const inTop = doseInUnit(u.maxDose, u.doseUnit, top.unit);
    if (inTop === null) return null;
    if (inTop > top.max) top = { max: u.maxDose, unit: u.doseUnit };
  }
  return top;
}

/**
 * What the label says about using a register product on `day`, on `crops`, at `dose` per hectare (in the farm
 * product's `unit`; null: not typed yet). A crop the register cannot name and a dose whose label text does not parse
 * are not checked.
 */
export function labelCheck(entry: RegisterEntryDto, ctx: { day: string; crops: readonly CropCode[]; dose: number | null; unit: ProductUnit }): LabelIssue[] {
  const issues: LabelIssue[] = [];
  const status = registerStatusAt(entry, ctx.day);
  if (status === "expired" || status === "withdrawn") issues.push({ kind: "status", status, until: status === "withdrawn" ? entry.withdrawnOn : registerUseUntil(entry) });
  else if (status === "sale_off" || status === "use_up") issues.push({ kind: "ending", status, until: registerUseUntil(entry) });
  const above = (uses: readonly RegisterUseDto[]) => {
    if (ctx.dose === null || ctx.dose <= 0) return null;
    const top = highestDose(uses);
    const dose = top ? doseInUnit(ctx.dose, ctx.unit, top.unit) : null;
    return top && dose !== null && dose > top.max * (1 + 1e-9) ? top : null;
  };
  let offLabel = false;
  for (const crop of new Set(ctx.crops)) {
    const uses = usesForCrop(entry.uses, crop);
    if (!uses) continue;
    if (!uses.length) {
      issues.push({ kind: "crop", crop });
      offLabel = true;
      continue;
    }
    const top = above(uses);
    if (top) issues.push({ kind: "dose", crop, ...top });
  }
  // On a crop the label does not cover there is no dose to compare with but the label's highest.
  const top = offLabel && entry.uses.length ? above(entry.uses) : null;
  if (top) issues.push({ kind: "dose", crop: null, ...top });
  return issues;
}
