import { createContext, useContext } from "react";
import type { AssetDto, AssetKind, ContactDto, CropDto, DayKind, NoteDto, ProductDto, TicketDetailDto, TreatmentDto, TreatmentKind, YieldDto } from "@sierra/shared";

export type FormRequest =
  | { kind: "ticket"; ticket?: TicketDetailDto; preset?: { assetIds?: string[]; contactIds?: string[] } }
  | { kind: "note"; note?: NoteDto; preset?: { assetId?: string; ticketId?: string; contactId?: string } }
  | { kind: "asset"; asset?: AssetDto; assetKind: AssetKind }
  | { kind: "contact"; contact?: ContactDto }
  | { kind: "workday"; userId?: string; date?: string; dayKind?: DayKind }
  | { kind: "crop"; crop?: CropDto; preset?: { fieldId?: string; season?: number } }
  | { kind: "treatment"; treatment?: TreatmentDto; preset?: { fieldId?: string; ticketId?: string; date?: string; kind?: TreatmentKind } }
  | { kind: "yield"; record?: YieldDto; preset?: { fieldId?: string; cropId?: string | null; season?: number; date?: string; areaHa?: number; ticketId?: string | null } }
  | { kind: "product"; product?: ProductDto }
  | { kind: "quick" };

export const FormsContext = createContext<{ open: (r: FormRequest) => void }>({ open: () => undefined });

export const useForms = () => useContext(FormsContext);
