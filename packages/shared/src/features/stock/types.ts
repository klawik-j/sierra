import type { CostBasis } from "../economics";
import type { TreatmentKind } from "../fieldwork";
import type { ProductKind, ProductUnit, RegisterStatus } from "../products";
import type { StockEntryKind, StockMovementKind, StockWarning } from "./enums";

/** What the stock on hand is worth, first in, first out: what is left is what was bought last, at those purchases' prices. */
export interface StockValueDto {
  /** Grosze, net or gross by the farm's `costBasis`. */
  amount: number;
  /** Quantity on hand (product unit) that has no price: an opening stock or a counted surplus of a product never bought. */
  unpriced: number;
  basis: CostBasis;
}

/** One product's stock. Every quantity is in the product's unit. */
export interface StockDto {
  productId: string;
  name: string;
  kind: ProductKind;
  unit: ProductUnit;
  archived: boolean;
  /** On hand after everything recorded: purchased − used + corrections. Negative when more was used than bought. */
  quantity: number;
  purchased: number;
  /** Used in done treatments. */
  used: number;
  /** What opening stocks and counts added (or took away, negative) to make the records match. */
  corrected: number;
  /** Needed by planned treatments. */
  planned: number;
  /** What is left once the plans are done: `quantity − planned`. */
  afterPlanned: number;
  /** How much the plans need beyond what is on hand (0: enough). */
  shortage: number;
  minQuantity: number | null;
  /** The day of the latest purchase, use or entry. */
  lastMovement: string | null;
  /** The day of the latest opening stock or count. */
  lastCount: string | null;
  /** Where its register entry stands today (plant protection products linked to the register); null otherwise. */
  registerStatus: RegisterStatus | null;
  /** The register's last day of use, when it has one. */
  useUntil: string | null;
  /** Purchase lines left out because their unit does not convert to the product's. */
  unconverted: number;
  warnings: StockWarning[];
  /** Null for whoever may not see money (employees). */
  value: StockValueDto | null;
}

/** An opening stock or count as entered. */
export interface StockEntryDto {
  id: string;
  productId: string;
  kind: StockEntryKind;
  date: string;
  quantity: number;
  unit: ProductUnit;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
}

/** One line of a product's history, oldest first. */
export interface StockMovementDto {
  kind: StockMovementKind;
  /** The purchase line, treatment or entry. */
  id: string;
  date: string;
  /** As written: the purchase line's quantity and unit, the treatment's quantity, the quantity entered. */
  quantity: number;
  unit: ProductUnit;
  /** What it changed in stock, in the product's unit (an entry: the correction it made). */
  change: number;
  /** On hand after it. */
  balance: number;
  /** A purchase line whose unit does not convert: shown, not counted. */
  skipped: boolean;
  purchaseId: string | null;
  /** Purchases, for `economics.manage` only. */
  counterparty: string | null;
  documentNo: string | null;
  amount: number | null;
  treatmentId: string | null;
  groupId: string | null;
  treatmentKind: TreatmentKind | null;
  fieldId: string | null;
  fieldName: string | null;
  fieldDeleted: boolean;
  /** Entries. */
  entry: StockEntryDto | null;
}

/** A planned treatment's need of the product. */
export interface StockPlannedDto {
  treatmentId: string;
  groupId: string | null;
  treatmentKind: TreatmentKind;
  date: string;
  fieldId: string;
  fieldName: string;
  fieldDeleted: boolean;
  quantity: number;
}

/** Part of the stock on hand and what it is worth: from a purchase, or valued at the price rule's purchase (an entry's surplus). */
export interface StockLayerDto {
  source: "purchase" | StockEntryKind;
  /** The purchase line or entry the quantity came in by. */
  id: string;
  date: string;
  quantity: number;
  /** Null: no purchase to price it by. */
  amount: number | null;
  /** The purchase the price is from. */
  priceDate: string | null;
}

export interface StockDetailDto extends StockDto {
  movements: StockMovementDto[];
  plannedUses: StockPlannedDto[];
  /** What the value is made of, newest first; null for whoever may not see money. */
  layers: StockLayerDto[] | null;
}
