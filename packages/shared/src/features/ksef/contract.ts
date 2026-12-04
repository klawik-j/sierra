import type { OkDto } from "../../core/types";
import type { KsefApproveInput, KsefConnectInput } from "./schemas";
import type { KsefInvoiceDto, KsefInvoiceSummaryDto, KsefStatusDto } from "./types";

/**
 * Endpoints of one farm; paths are relative to `/api/o/:orgId`. Connecting and disconnecting are the owner's
 * (`org.manage`); everything else needs `economics.manage`: employees see no invoices.
 */
export interface KsefRoutes {
  "GET /ksef": { res: KsefStatusDto };
  /** Checks the token with KSeF, then keeps it (encrypted). Again with a new token to reconnect. */
  "PUT /ksef": { body: KsefConnectInput; res: KsefStatusDto };
  /** Forgets the token. `invoices=all` also removes the downloaded invoices (purchases and costs made from them stay). */
  "DELETE /ksef": { query: { invoices?: "all" }; res: OkDto };
  /** Starts downloading new invoices now; the status says when it is done. */
  "POST /ksef/sync": { res: KsefStatusDto };
  "GET /ksef/invoices": { query: { status?: string }; res: KsefInvoiceSummaryDto[] };
  "GET /ksef/invoices/:id": { res: KsefInvoiceDto };
  /** The invoice as KSeF keeps it (FA XML), for audit. */
  "GET /ksef/invoices/:id/xml": { res: { fileName: string; xml: string } };
  /** Makes the purchase and costs (a correction: changes those of the invoice it corrects). */
  "POST /ksef/invoices/:id/approve": { body: KsefApproveInput; res: OkDto };
  "POST /ksef/invoices/:id/ignore": { res: OkDto };
  /** Back to the inbox: removes the purchase and costs approval made. */
  "POST /ksef/invoices/:id/reopen": { res: OkDto };
}
