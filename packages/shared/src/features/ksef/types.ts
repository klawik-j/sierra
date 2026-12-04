import type { CostCategory } from "../economics";
import type { ProductUnit, RegisterProductDto } from "../products";
import type { KsefConnectionState, KsefEnvironment, KsefInvoiceKind, KsefInvoiceStatus, KsefLineAction, KsefSuggestionSource } from "./enums";

/** Amounts are whole grosze throughout; times are ISO strings, days `YYYY-MM-DD`. */
export interface KsefStatusDto {
  connected: boolean;
  /** Whether the server can keep a token at all (it holds the key that encrypts it). */
  secretsReady: boolean;
  /** Whether this farm may connect to the ministry's TEST environment instead of the real KSeF. */
  testAllowed: boolean;
  nip: string | null;
  environment: KsefEnvironment;
  state: KsefConnectionState | null;
  /** The error code of the last failure (`ksef_token_expired`, `ksef_unavailable`, ...), with KSeF's own words. */
  error: string | null;
  errorDetail: string | null;
  /** When the token stops working, when KSeF says. */
  tokenValidTo: string | null;
  /** First day asked for, and how far KSeF's invoices have been read (its High Water Mark). */
  syncFrom: string | null;
  syncedTo: string | null;
  lastSyncAt: string | null;
  /** New invoices the last sync brought. */
  lastSyncCount: number | null;
  /** A sync is running or waiting its turn. */
  syncing: boolean;
  /** The earliest time the next sync may start (KSeF asks for at least 15 minutes between them). */
  nextSyncAt: string | null;
  connectedAt: string | null;
  /** Invoices waiting in the inbox. */
  inbox: number;
}

export interface KsefInvoiceSummaryDto {
  id: string;
  ksefNumber: string;
  environment: KsefEnvironment;
  kind: KsefInvoiceKind;
  /** The seller's invoice number. */
  number: string;
  issueDate: string;
  sellerNip: string | null;
  sellerName: string | null;
  currency: string;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  status: KsefInvoiceStatus;
  lineCount: number;
  /** A correction: the KSeF number of the invoice it corrects. */
  corrects: string | null;
  /** The purchase approval made; null when none was (only costs, or all ignored) or it was deleted since. */
  purchaseId: string | null;
  importedAt: string;
  decidedAt: string | null;
  /** False when Sierra could not read the invoice (another form, broken file): it can only be left out. */
  readable: boolean;
}

export interface KsefSuggestionDto {
  source: KsefSuggestionSource;
  action: KsefLineAction;
  productId: string | null;
  packSize: number | null;
  packUnit: ProductUnit | null;
  costCategory: CostCategory | null;
  /** `register`: the register entry to add as a farm product first. */
  register: RegisterProductDto | null;
}

export interface KsefLineDto {
  id: string;
  position: number;
  description: string;
  code: string | null;
  /** As written on the invoice. */
  unit: string | null;
  quantity: number | null;
  unitPrice: number | null;
  netAmount: number;
  grossAmount: number;
  vatRate: string | null;
  /** A correction's row showing the state before it. */
  before: boolean;
  /** Approved: what the line became. */
  action: KsefLineAction | null;
  productId: string | null;
  productName: string | null;
  packSize: number | null;
  packUnit: ProductUnit | null;
  costCategory: CostCategory | null;
  costId: string | null;
  /** New: what Sierra suggests. */
  suggestion: KsefSuggestionDto | null;
}

/** How a correction changes the invoice it corrects. */
export interface KsefCorrectionDto {
  /** The corrected invoice in Sierra; null when it is not here (before the first day synced, or another source). */
  original: { id: string; number: string; status: KsefInvoiceStatus } | null;
  /** Changes to the original's lines, with what each line became. */
  changes: {
    lineId: string;
    description: string;
    action: KsefLineAction | null;
    quantity: number;
    unit: string | null;
    netAmount: number;
    grossAmount: number;
  }[];
  /** Rows that match no line of the original (`lineId` is the row to decide on). Positive ones can be decided like any line. */
  unmatched: { lineId: string; description: string; quantity: number; netAmount: number; grossAmount: number }[];
}

export interface KsefInvoiceDto extends KsefInvoiceSummaryDto {
  deliveryDate: string | null;
  buyerNip: string | null;
  buyerName: string | null;
  correctionReason: string | null;
  /** Why it could not be read, when `readable` is false. */
  readError: string | null;
  lines: KsefLineDto[];
  /** The seller among the farm's contacts (same name or company), suggested for the purchase. */
  contactId: string | null;
  correction: KsefCorrectionDto | null;
  /** Corrections of this invoice in Sierra. */
  correctedBy: { id: string; number: string; status: KsefInvoiceStatus }[];
  /** Costs approval made. */
  costIds: string[];
}
