import { cropKey } from "../economics";
import type { CropCode, CropRole, YieldOutput, YieldUnit } from "../fieldwork";

/** Kilograms in one unit of a yield; pieces (bales) do not convert. */
export const yieldUnitKg: Record<YieldUnit, number | null> = { t: 1000, dt: 100, kg: 1, pcs: null };

/** A quantity in another yield unit; null when the two do not convert (pieces and weight). */
export function convertYield(quantity: number, from: YieldUnit, to: YieldUnit) {
  if (from === to) return quantity;
  const a = yieldUnitKg[from];
  const b = yieldUnitKg[to];
  return a === null || b === null ? null : (quantity * a) / b;
}

/** A crop on a field in a season, as the rotation maths need it (`CropDto` fits). */
export interface AreaCrop {
  fieldId: string;
  season: number;
  crop: CropCode;
  name: string | null;
  role: CropRole;
  /** Null: the whole field (or what the field's other crops of the role leave). */
  areaHa: number | null;
}

/** What the plan maths need of a crop (`CropDto` fits). */
export interface PlanCrop extends AreaCrop {
  id: string;
  plannedYield: number | null;
  plannedUnit: YieldUnit;
}

/** What the plan maths need of a recorded yield (`YieldDto` fits). */
export interface PlanYield {
  fieldId: string;
  cropId: string | null;
  season: number;
  areaHa: number;
  quantity: number;
  unit: YieldUnit;
  output: YieldOutput;
}

/**
 * The hectares a crop covers: its own area, else what of the field its siblings of the same role (same field and
 * season) leave, shared equally among those without an area. Null when the field has no area.
 */
export function cropAreaHa(crop: AreaCrop, all: readonly AreaCrop[], fieldAreaHa: number | null) {
  if (crop.areaHa !== null) return crop.areaHa;
  if (fieldAreaHa === null) return null;
  const siblings = all.filter((c) => c.fieldId === crop.fieldId && c.season === crop.season && c.role === crop.role);
  const taken = siblings.reduce((sum, c) => sum + (c.areaHa ?? 0), 0);
  const open = siblings.filter((c) => c.areaHa === null).length || 1;
  return Math.max(0, fieldAreaHa - taken) / open;
}

/** Planned against recorded yield of one crop on one field. Quantities are in `unit`. */
export interface CropPlan {
  cropId: string;
  fieldId: string;
  season: number;
  crop: CropCode;
  name: string | null;
  areaHa: number | null;
  unit: YieldUnit;
  plannedPerHa: number | null;
  /** Planned per hectare × the crop's area. */
  plannedTotal: number | null;
  /** Main output recorded for the crop; null when nothing is recorded. */
  actualTotal: number | null;
  /** Hectares harvested in the recorded yields. */
  harvestedHa: number;
  /** Recorded total ÷ harvested hectares, so a harvest recorded in part still compares fairly. */
  actualPerHa: number | null;
  /** Actual per hectare ÷ planned per hectare (1 = as planned). */
  ratio: number | null;
  /** Yields left out because their unit does not convert to `unit` (pieces against weight). */
  unconverted: number;
}

/**
 * Plan against harvest for each crop of `crops`. A yield counts for its crop; a yield recorded without a crop counts
 * for its field's only crop of that role in the season. Only the main output (grain, roots) is compared, never straw.
 */
export function cropPlans(crops: readonly PlanCrop[], yields: readonly PlanYield[], fieldAreaHa: (fieldId: string) => number | null): CropPlan[] {
  const byCrop = new Map<string, PlanYield[]>();
  for (const y of yields) {
    if (y.output !== "main") continue;
    let id = y.cropId;
    if (!id) {
      const own = crops.filter((c) => c.fieldId === y.fieldId && c.season === y.season);
      const main = own.filter((c) => c.role === "main");
      id = main.length === 1 ? main[0]!.id : own.length === 1 ? own[0]!.id : null;
    }
    if (id) byCrop.set(id, [...(byCrop.get(id) ?? []), y]);
  }
  return crops.map((c) => {
    const areaHa = cropAreaHa(c, crops, fieldAreaHa(c.fieldId));
    const recorded = byCrop.get(c.id) ?? [];
    const unit: YieldUnit = c.plannedYield !== null ? c.plannedUnit : (recorded[0]?.unit ?? c.plannedUnit);
    let actual: number | null = null;
    let harvestedHa = 0;
    let unconverted = 0;
    for (const y of recorded) {
      const q = convertYield(y.quantity, y.unit, unit);
      if (q === null) {
        unconverted++;
        continue;
      }
      actual = (actual ?? 0) + q;
      harvestedHa += y.areaHa;
    }
    const plannedPerHa = c.plannedYield;
    const plannedTotal = plannedPerHa !== null && areaHa !== null ? plannedPerHa * areaHa : null;
    const actualPerHa = actual !== null && harvestedHa > 0 ? actual / harvestedHa : null;
    return {
      cropId: c.id,
      fieldId: c.fieldId,
      season: c.season,
      crop: c.crop,
      name: c.name,
      areaHa,
      unit,
      plannedPerHa,
      plannedTotal,
      actualTotal: actual,
      harvestedHa,
      actualPerHa,
      ratio: actualPerHa !== null && plannedPerHa ? actualPerHa / plannedPerHa : null,
      unconverted,
    };
  });
}

/** One crop of a season over all its fields. */
export interface CropPlanSummary {
  key: string;
  crop: CropCode;
  name: string | null;
  fields: number;
  areaHa: number;
  unit: YieldUnit;
  /** Hectares that have a plan, and what is planned on them. */
  plannedHa: number;
  plannedTotal: number | null;
  plannedPerHa: number | null;
  harvestedHa: number;
  actualTotal: number | null;
  actualPerHa: number | null;
  ratio: number | null;
}

/**
 * The plans of one season added up per crop, biggest area first. The unit is the first plan's (else the first
 * recorded yield's); other units are converted, and what does not convert is left out.
 */
export function summarizePlans(plans: readonly CropPlan[]): CropPlanSummary[] {
  const groups = new Map<string, CropPlan[]>();
  for (const p of plans) groups.set(cropKey(p.crop, p.name), [...(groups.get(cropKey(p.crop, p.name)) ?? []), p]);
  const out = [...groups.entries()].map(([key, list]): CropPlanSummary => {
    const unit = (list.find((p) => p.plannedPerHa !== null) ?? list.find((p) => p.actualTotal !== null) ?? list[0]!).unit;
    let plannedHa = 0;
    let plannedTotal: number | null = null;
    let actualTotal: number | null = null;
    let harvestedHa = 0;
    for (const p of list) {
      if (p.plannedTotal !== null && p.areaHa !== null) {
        const q = convertYield(p.plannedTotal, p.unit, unit);
        if (q !== null) {
          plannedTotal = (plannedTotal ?? 0) + q;
          plannedHa += p.areaHa;
        }
      }
      if (p.actualTotal !== null) {
        const q = convertYield(p.actualTotal, p.unit, unit);
        if (q !== null) {
          actualTotal = (actualTotal ?? 0) + q;
          harvestedHa += p.harvestedHa;
        }
      }
    }
    const plannedPerHa = plannedTotal !== null && plannedHa > 0 ? plannedTotal / plannedHa : null;
    const actualPerHa = actualTotal !== null && harvestedHa > 0 ? actualTotal / harvestedHa : null;
    return {
      key,
      crop: list[0]!.crop,
      name: list[0]!.name,
      fields: new Set(list.map((p) => p.fieldId)).size,
      areaHa: list.reduce((sum, p) => sum + (p.areaHa ?? 0), 0),
      unit,
      plannedHa,
      plannedTotal,
      plannedPerHa,
      harvestedHa,
      actualTotal,
      actualPerHa,
      ratio: actualPerHa !== null && plannedPerHa ? actualPerHa / plannedPerHa : null,
    };
  });
  return out.sort((a, b) => b.areaHa - a.areaHa || a.key.localeCompare(b.key));
}
