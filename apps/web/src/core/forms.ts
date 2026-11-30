import { createContext, useContext } from "react";
import type { AssetDto, AssetKind, ContactDto, DayKind, NoteDto, TicketDetailDto } from "@sierra/shared";

export type FormRequest =
  | { kind: "ticket"; ticket?: TicketDetailDto; preset?: { assetIds?: string[]; contactIds?: string[] } }
  | { kind: "note"; note?: NoteDto; preset?: { assetId?: string; ticketId?: string; contactId?: string } }
  | { kind: "asset"; asset?: AssetDto; assetKind: AssetKind }
  | { kind: "contact"; contact?: ContactDto }
  | { kind: "workday"; userId?: string; date?: string; dayKind?: DayKind }
  | { kind: "quick" };

export const FormsContext = createContext<{ open: (r: FormRequest) => void }>({ open: () => undefined });

export const useForms = () => useContext(FormsContext);
