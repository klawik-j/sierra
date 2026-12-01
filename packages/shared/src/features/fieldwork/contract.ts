import type { IdDto, OkDto } from "../../core/types";
import type { CropInput, CropUpdate, TreatmentInput, YieldInput } from "./schemas";
import type { CropDto, TreatmentDto, YieldDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. Seasons are harvest years, passed as `season=2027`. */
export interface FieldworkRoutes {
  "GET /crops": { query: { season?: string; fieldId?: string }; res: CropDto[] };
  "POST /crops": { body: CropInput; res: IdDto };
  "PUT /crops/:id": { body: CropUpdate; res: OkDto };
  "DELETE /crops/:id": { res: OkDto };
  "GET /treatments": { query: { season?: string; fieldId?: string; ticketId?: string }; res: TreatmentDto[] };
  "POST /treatments": { body: TreatmentInput; res: IdDto };
  "PUT /treatments/:id": { body: TreatmentInput; res: OkDto };
  "DELETE /treatments/:id": { res: OkDto };
  "GET /yields": { query: { season?: string; fieldId?: string }; res: YieldDto[] };
  "POST /yields": { body: YieldInput; res: IdDto };
  "PUT /yields/:id": { body: YieldInput; res: OkDto };
  "DELETE /yields/:id": { res: OkDto };
}
