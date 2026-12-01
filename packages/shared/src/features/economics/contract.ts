import type { IdDto, OkDto } from "../../core/types";
import type { CostInput, EconomicsSettingsInput, PurchaseInput, RevenueInput } from "./schemas";
import type { CostDto, EconomicsReportDto, EconomicsSettingsDto, PurchaseDto, RevenueDto, TreatmentCostDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. Every one needs `economics.manage`: employees see no money. */
export interface EconomicsRoutes {
  "GET /economics/settings": { res: EconomicsSettingsDto };
  "PUT /economics/settings": { body: EconomicsSettingsInput; res: OkDto };
  /** One season's costs and revenues per field and per crop, with what is missing. */
  "GET /economics/report": { query: { season: string }; res: EconomicsReportDto };
  /** What treatments' products cost, by the price rule; filtered like `GET /treatments`. */
  "GET /economics/treatment-costs": { query: { season?: string; fieldId?: string }; res: TreatmentCostDto[] };
  "GET /purchases": { query: { productId?: string }; res: PurchaseDto[] };
  "POST /purchases": { body: PurchaseInput; res: IdDto };
  "PUT /purchases/:id": { body: PurchaseInput; res: OkDto };
  "DELETE /purchases/:id": { res: OkDto };
  "GET /costs": { query: { season?: string }; res: CostDto[] };
  "POST /costs": { body: CostInput; res: IdDto };
  "PUT /costs/:id": { body: CostInput; res: OkDto };
  "DELETE /costs/:id": { res: OkDto };
  "GET /revenues": { query: { season?: string }; res: RevenueDto[] };
  "POST /revenues": { body: RevenueInput; res: IdDto };
  "PUT /revenues/:id": { body: RevenueInput; res: OkDto };
  "DELETE /revenues/:id": { res: OkDto };
}
