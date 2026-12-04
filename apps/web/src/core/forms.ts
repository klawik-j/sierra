import { createContext, useContext } from "react";
import type { AssetDto, AssetKind, ContactDto, CostDto, CropCode, CropDto, DayKind, NoteDto, ProductDto, PurchaseDto, RevenueDto, RevenueKind, StockEntryDto, StockEntryKind, TicketDetailDto, TreatmentDto, TreatmentKind, TreatmentStatus, YieldDto, YieldOutput } from "@sierra/shared";

export type FormRequest =
  | { kind: "ticket"; ticket?: TicketDetailDto; preset?: TicketPreset }
  | { kind: "note"; note?: NoteDto; preset?: { assetId?: string; ticketId?: string; contactId?: string } }
  | { kind: "asset"; asset?: AssetDto; assetKind: AssetKind }
  | { kind: "contact"; contact?: ContactDto }
  | { kind: "workday"; userId?: string; date?: string; dayKind?: DayKind }
  | { kind: "crop"; crop?: CropDto; preset?: { fieldId?: string; season?: number } }
  | { kind: "treatment"; treatment?: TreatmentDto; group?: TreatmentDto[]; preset?: TreatmentPreset }
  | { kind: "treatmentDone"; items: TreatmentDto[]; date?: string; performedBy?: string }
  | { kind: "yield"; record?: YieldDto; preset?: { fieldId?: string; cropId?: string | null; season?: number; date?: string; areaHa?: number; ticketId?: string | null } }
  | { kind: "product"; product?: ProductDto }
  | { kind: "purchase"; purchase?: PurchaseDto; productId?: string }
  | { kind: "cost"; cost?: CostDto; preset?: { season?: number; fieldId?: string; cropId?: string | null } }
  | { kind: "revenue"; revenue?: RevenueDto; preset?: { kind?: RevenueKind; season?: number; crop?: CropCode; cropName?: string | null; output?: YieldOutput } }
  | { kind: "stockEntry"; productId: string; entry?: StockEntryDto; entryKind?: StockEntryKind }
  | { kind: "stockMinimum"; productId: string }
  | { kind: "quick" };

export interface TicketPreset {
  assetIds?: string[];
  contactIds?: string[];
  title?: string;
  description?: string;
  checklist?: string[];
  dueDate?: string;
  /** Planned treatments the new ticket is created for; they are linked to it. */
  treatmentIds?: string[];
}

export interface TreatmentPreset {
  fieldId?: string;
  /** Several fields at once. */
  fieldIds?: string[];
  ticketId?: string;
  date?: string;
  kind?: TreatmentKind;
  status?: TreatmentStatus;
  /** A copy: the work, products, doses, machines and notes of these records (one treatment, or a group). */
  template?: TreatmentDto[];
  /** Opens the field picker straight away. */
  pickFields?: boolean;
}

export const FormsContext = createContext<{ open: (r: FormRequest) => void }>({ open: () => undefined });

export const useForms = () => useContext(FormsContext);
