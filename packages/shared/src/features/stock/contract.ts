import type { IdDto, OkDto } from "../../core/types";
import type { StockEntryInput, StockMinimumInput } from "./schemas";
import type { StockDetailDto, StockDto } from "./types";

/**
 * Endpoints of one farm; paths are relative to `/api/o/:orgId`. Every member reads quantities; values, prices and
 * sellers only reach `economics.manage`. Entries and minimums are `fieldwork.manage`.
 */
export interface StockRoutes {
  /** Every live product, and archived ones with something in stock or planned. */
  "GET /stock": { res: StockDto[] };
  /** One product (archived too) with its history and planned uses. */
  "GET /stock/:productId": { res: StockDetailDto };
  "POST /stock/:productId/entries": { body: StockEntryInput; res: IdDto };
  "PUT /stock/entries/:id": { body: StockEntryInput; res: OkDto };
  "DELETE /stock/entries/:id": { res: OkDto };
  "PUT /stock/:productId/minimum": { body: StockMinimumInput; res: OkDto };
}
