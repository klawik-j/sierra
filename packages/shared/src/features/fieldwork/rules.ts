import { can, type Actor } from "../../core/permissions";
import { winterCrops, type CropCode, type CropRole, type TreatmentKind } from "./enums";

/** Recording work is for everyone with `fieldwork.record`; a record can be changed by whoever made it, or by a manager. */
export const canEditFieldRecord = (a: Actor, createdBy: string | null) => can(a.role, "fieldwork.manage", a.settings) || (can(a.role, "fieldwork.record", a.settings) && createdBy === a.userId);

/** Planning treatments ahead and handing them to a worker as a ticket: owner and admin. */
export const canPlanTreatment = (a: Actor) => can(a.role, "fieldwork.plan", a.settings);

/** A plan is marked done by whoever could record the work, the worker who did it included, whoever planned it. */
export const canCompleteTreatment = (a: Actor) => can(a.role, "fieldwork.record", a.settings);

/** Harvested in autumn, so a crop of this year is still standing when next season's work starts. */
const lateCrops: readonly CropCode[] = ["grain_maize", "silage_maize", "sugar_beet", "potatoes", "sunflower", "soybean"];

const yearOf = (date: string) => Number(date.slice(0, 4));
const monthOf = (date: string) => Number(date.slice(5, 7));

/**
 * The season (harvest year) work done on `date` most likely belongs to when no crop says otherwise.
 * From August on, work is for next year's crop: stubble tillage, autumn sowing, spraying winter crops. A harvest is always this year's.
 */
export function workSeason(date: string, kind: TreatmentKind = "other") {
  return monthOf(date) < 8 || kind === "harvest" ? yearOf(date) : yearOf(date) + 1;
}

export interface CropChoice {
  id: string;
  season: number;
  crop: CropCode;
  role: CropRole;
}

/**
 * Which of a field's crops a treatment on `date` is most likely for. The user sees the answer and can change it.
 * Until July it is this year's crop. From August a harvest is this year's, tillage and sowing are for next year's,
 * and other work goes to a late crop still standing (maize, beet, potatoes, ...) before next year's crop.
 */
export function suggestCrop<C extends CropChoice>(crops: readonly C[], date: string, kind: TreatmentKind): C | null {
  const year = yearOf(date);
  const of = (season: number) => crops.filter((c) => c.season === season).sort((a, b) => Number(a.role !== "main") - Number(b.role !== "main"));
  const older = of(year);
  if (monthOf(date) < 8) return older[0] ?? null;
  const newer = of(year + 1);
  if (kind === "harvest") return older[0] ?? newer[0] ?? null;
  if (kind === "tillage" || kind === "sowing") return newer[0] ?? older.find((c) => c.role === "catch") ?? null;
  return older.find((c) => lateCrops.includes(c.crop)) ?? newer[0] ?? older.find((c) => !winterCrops.includes(c.crop)) ?? null;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Dose per hectare and total quantity of a product, the missing one worked out from the area. */
export function lineAmounts(dose: number | null, quantity: number | null, areaHa: number) {
  if (dose !== null && quantity !== null) return { dose, quantity };
  if (dose !== null) return { dose, quantity: round6(dose * areaHa) };
  if (quantity !== null) return { dose: round6(quantity / areaHa), quantity };
  throw new Error("A dose or a quantity is needed");
}

/**
 * Amounts of one shared product line on each field of a treatment done on several fields (`areas` in hectares, one per
 * field). A dose applies to every field; a total is spread over the fields by area and, without a dose, gives the dose.
 * With one field this is `lineAmounts`.
 */
export function spreadLine(dose: number | null, quantity: number | null, areas: readonly number[]) {
  const total = areas.reduce((sum, a) => sum + a, 0);
  if (quantity === null) {
    if (dose === null) throw new Error("A dose or a quantity is needed");
    return areas.map((a) => ({ dose, quantity: round6(dose * a) }));
  }
  const perHa = dose ?? round6(quantity / total);
  if (areas.length === 1) return [{ dose: perHa, quantity }];
  return areas.map((a) => ({ dose: perHa, quantity: round6((quantity * a) / total) }));
}
