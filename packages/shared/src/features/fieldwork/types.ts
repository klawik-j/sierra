import type { ProductKind, ProductUnit } from "../products";
import type { CropCode, CropRole, TreatmentKind, TreatmentStatus, YieldOutput, YieldUnit } from "./enums";

/** What a field grows in one season. */
export interface CropDto {
  id: string;
  fieldId: string;
  /** Kept readable after the field is deleted. */
  fieldName: string;
  /** Harvest year. */
  season: number;
  crop: CropCode;
  /** The crop's EPPO code (`cropEppoCodes`), which the plant protection record names it by; null for a catch crop and "other". */
  eppoCode: string | null;
  name: string | null;
  variety: string | null;
  role: CropRole;
  /** Null: the whole field. */
  areaHa: number | null;
  notes: string | null;
  /** Planned yield of the main output per hectare, in `plannedUnit`; null: no plan. */
  plannedYield: number | null;
  plannedUnit: YieldUnit;
  /** Treatments and yields recorded for it; a crop with records cannot be deleted. */
  recordCount: number;
  createdAt: string;
}

/** A product as used in one treatment. Quantities are in the product's unit, which cannot change once it is used. */
export interface TreatmentLineDto {
  productId: string;
  productName: string;
  productKind: ProductKind;
  unit: ProductUnit;
  /** Per hectare. */
  dose: number;
  /** In total: what a price per unit is multiplied by. */
  quantity: number;
}

export interface TreatmentDto {
  id: string;
  fieldId: string;
  fieldName: string;
  cropId: string | null;
  season: number;
  kind: TreatmentKind;
  /** Planned treatments do not count as work done: not in economics, not in the plant protection record. */
  status: TreatmentStatus;
  /** Shared by the records of one treatment saved on several fields at once; null for a treatment of one field. */
  groupId: string | null;
  date: string;
  startTime: string | null;
  areaHa: number;
  ticketId: string | null;
  machineIds: string[];
  performedBy: string | null;
  reason: string | null;
  bbch: number | null;
  waterLPerHa: number | null;
  notes: string | null;
  products: TreatmentLineDto[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A treatment saved on several fields: the group (null for one field) and one record per field, in the order sent. */
export interface TreatmentBatchDto {
  groupId: string | null;
  ids: string[];
}

export interface YieldDto {
  id: string;
  fieldId: string;
  fieldName: string;
  cropId: string | null;
  season: number;
  date: string | null;
  areaHa: number;
  quantity: number;
  unit: YieldUnit;
  output: YieldOutput;
  moisturePct: number | null;
  ticketId: string | null;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}
