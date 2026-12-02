import type { CropCode, CropRole, TreatmentKind, YieldOutput, YieldUnit } from "../fieldwork";
import type { ProductKind, ProductUnit } from "../products";
import type { CostBasis, CostCategory, DocumentSource, ReportCostKey, RevenueKind } from "./enums";

/** Amounts are whole grosze throughout. */
export interface EconomicsSettingsDto {
  costBasis: CostBasis;
  /** False while the farm has not said which amounts count, and the default (gross) is used. */
  chosen: boolean;
}

export interface PurchaseLineDto {
  id: string;
  productId: string | null;
  productName: string | null;
  /** The product's own unit, which treatments count in. */
  productUnit: ProductUnit | null;
  description: string | null;
  quantity: number;
  /** The unit bought in; the same kind as the product's (t or kg for a product in kg). */
  unit: ProductUnit;
  netAmount: number;
  vatRate: string | null;
  grossAmount: number;
}

export interface PurchaseDto {
  id: string;
  date: string;
  counterparty: string | null;
  contactId: string | null;
  documentNo: string | null;
  source: DocumentSource;
  /** The document's id at its source, e.g. the KSeF number. */
  sourceRef: string | null;
  notes: string | null;
  lines: PurchaseLineDto[];
  netTotal: number;
  grossTotal: number;
  createdBy: string | null;
  createdAt: string;
}

/** Shared by costs and revenues: the document and what it belongs to. */
interface EntryDto {
  id: string;
  date: string;
  season: number;
  description: string | null;
  /** A field, and optionally one of its crops. */
  fieldId: string | null;
  fieldName: string | null;
  cropId: string | null;
  /** A crop across every field growing it in the season. Null with no field: the whole farm. */
  crop: CropCode | null;
  cropName: string | null;
  counterparty: string | null;
  contactId: string | null;
  documentNo: string | null;
  netAmount: number;
  vatRate: string | null;
  grossAmount: number;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface CostDto extends EntryDto {
  category: CostCategory;
}

export interface RevenueDto extends EntryDto {
  kind: RevenueKind;
  output: YieldOutput | null;
  quantity: number | null;
  unit: YieldUnit | null;
}

/** The purchase a product's price was taken from. */
export interface PriceSourceDto {
  purchaseId: string;
  date: string;
  counterparty: string | null;
  /** What the purchase line says: this quantity, in this unit, for this amount (net or gross by the farm's setting). */
  quantity: number;
  unit: ProductUnit;
  amount: number;
  /** No purchase on or before the treatment day, so the first one after it was used. */
  later: boolean;
}

export interface TreatmentCostLineDto {
  productId: string;
  productName: string;
  productKind: ProductKind;
  quantity: number;
  unit: ProductUnit;
  /** Null: no purchase of this product, so its cost is unknown. */
  cost: number | null;
  price: PriceSourceDto | null;
}

/** What a treatment's products cost. */
export interface TreatmentCostDto {
  treatmentId: string;
  fieldId: string;
  fieldName: string;
  cropId: string | null;
  season: number;
  kind: TreatmentKind;
  date: string;
  areaHa: number;
  lines: TreatmentCostLineDto[];
  /** The priced lines added up. */
  total: number;
  /** Lines without a price; while any, `total` is short of the real cost. */
  unpriced: number;
}

export interface BreakdownDto {
  /** Sales of the harvest. */
  sales: number;
  /** Harvest kept on the farm, valued by the farm. */
  valuation: number;
  /** Harvest not sold or valued yet, at the season's average price of that crop. An estimate, shown as one. */
  estimate: number;
  subsidies: number;
  otherRevenue: number;
  revenue: number;
  /** Costs of this field or crop, by category. */
  direct: Partial<Record<ReportCostKey, number>>;
  directTotal: number;
  /** Revenue minus direct costs (nadwyżka bezpośrednia). */
  margin: number;
  /** Its share of the farm-wide costs, by hectares. */
  overhead: Partial<Record<ReportCostKey, number>>;
  overheadTotal: number;
  result: number;
  /** Product lines without a price: the costs are incomplete while this is above 0. */
  unpriced: number;
}

/** A cost or revenue entry as it lands in one row: whole, or its share when spread over several. */
export interface RowItemDto {
  ref: "cost" | "revenue";
  id: string;
  amount: number;
  /** Spread over fields by hectares (whole farm, or a crop on several fields). */
  spread: boolean;
}

/** One crop's harvest in a row, valued. */
export interface RowHarvestDto {
  pool: string;
  /** Tonnes, or pieces for bales. */
  quantity: number;
  sales: number;
  valuation: number;
  estimate: number;
}

export interface ReportRowDto {
  /** Field id, crop key (`winter_wheat`, `other:facelia`) or `none` for records without a crop. */
  key: string;
  fieldId: string | null;
  /** Field rows: the field's name, kept for a deleted field. */
  fieldName: string | null;
  /** Field rows: the field was deleted; its records, area and figures stay. */
  fieldDeleted: boolean;
  crop: CropCode | null;
  cropName: string | null;
  /** Field: its area. Crop: the hectares it is grown on. Null: unknown, so no per-hectare figures. */
  areaHa: number | null;
  /** Crops on the field, or fields of the crop. */
  cropIds: string[];
  fieldIds: string[];
  breakdown: BreakdownDto;
  treatmentIds: string[];
  items: RowItemDto[];
  harvest: RowHarvestDto[];
  /** A main crop in the row has no main yield recorded yet. */
  noYield: boolean;
}

/** All of one season's harvest of one crop and output, with what was sold and valued, and the price that follows. */
export interface SalePoolDto {
  key: string;
  crop: CropCode;
  cropName: string | null;
  output: YieldOutput;
  /** "t", or "pcs" for bales. */
  unit: "t" | "pcs";
  harvested: number;
  sold: number;
  valued: number;
  salesAmount: number;
  valuationAmount: number;
  /** Amount per `unit`, unrounded: what sold and valued harvest brought on average. Null without sales. */
  price: number | null;
  estimate: number;
  /** Sold beyond the recorded harvest: kept out of the fields. */
  unassigned: number;
}

export type GapDto =
  | { kind: "no_price"; productId: string; productName: string; unit: ProductUnit; quantity: number; lines: number }
  | { kind: "no_crop"; fieldId: string; fieldName: string; fieldDeleted: boolean; treatments: number; yields: number; entries: number }
  | { kind: "no_area"; fieldId: string; fieldName: string; fieldDeleted: boolean }
  | { kind: "unsold"; pool: string; crop: CropCode; cropName: string | null; output: YieldOutput; quantity: number; unit: "t" | "pcs" }
  | { kind: "estimated"; pool: string; crop: CropCode; cropName: string | null; output: YieldOutput; quantity: number; unit: "t" | "pcs"; amount: number }
  | { kind: "sold_without_yield"; pool: string; crop: CropCode; cropName: string | null; output: YieldOutput; amount: number }
  | { kind: "unspread"; crop: CropCode | null; cropName: string | null; amount: number };

export interface EconomicsReportDto {
  season: number;
  costBasis: CostBasis;
  basisChosen: boolean;
  /** The whole farm: every row plus `unassigned`. */
  totals: BreakdownDto;
  /** Hectares farm-wide costs and revenues were spread over. */
  spreadAreaHa: number;
  fields: ReportRowDto[];
  crops: ReportRowDto[];
  /** What no field carries: sales beyond the recorded harvest, costs that had no hectares to spread over. */
  unassigned: BreakdownDto;
  treatments: TreatmentCostDto[];
  pools: SalePoolDto[];
  gaps: GapDto[];
}

/** Inputs of the report, as the API loads them. */
export interface ReportInput {
  season: number;
  costBasis: CostBasis;
  /** Every field the season's records name. A deleted one has the area it had when it was deleted. */
  fields: { id: string; name: string; areaHa: number | null; deleted?: boolean }[];
  crops: { id: string; fieldId: string; crop: CropCode; name: string | null; role: CropRole; areaHa: number | null }[];
  treatments: TreatmentCostDto[];
  yields: { fieldId: string; cropId: string | null; quantity: number; unit: YieldUnit; output: YieldOutput }[];
  costs: Pick<CostDto, "id" | "category" | "fieldId" | "cropId" | "crop" | "cropName" | "netAmount" | "grossAmount">[];
  revenues: Pick<RevenueDto, "id" | "kind" | "fieldId" | "cropId" | "crop" | "cropName" | "output" | "quantity" | "unit" | "netAmount" | "grossAmount">[];
}
