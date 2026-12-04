import type { IdDto, OkDto } from "../../core/types";
import type { TicketRefDto } from "../tickets";
import type { CropInput, CropUpdate, TreatmentBatchInput, TreatmentCompleteInput, TreatmentInput, TreatmentTicketInput, YieldInput } from "./schemas";
import type { CropDto, TreatmentBatchDto, TreatmentDto, YieldDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. Seasons are harvest years, passed as `season=2027`. */
export interface FieldworkRoutes {
  "GET /crops": { query: { season?: string; fieldId?: string }; res: CropDto[] };
  "POST /crops": { body: CropInput; res: IdDto };
  "PUT /crops/:id": { body: CropUpdate; res: OkDto };
  "DELETE /crops/:id": { res: OkDto };
  /** `status=planned` or `done`; `groupId` gives the records of one treatment saved on several fields. */
  "GET /treatments": { query: { season?: string; fieldId?: string; ticketId?: string; status?: string; groupId?: string }; res: TreatmentDto[] };
  "POST /treatments": { body: TreatmentInput; res: IdDto };
  /** One treatment on several fields: a record per field, grouped. */
  "POST /treatments/batch": { body: TreatmentBatchInput; res: TreatmentBatchDto };
  /** Replaces a group: listed records are updated, new fields added, records left out deleted. */
  "PUT /treatments/group/:groupId": { body: TreatmentBatchInput; res: OkDto };
  "DELETE /treatments/group/:groupId": { res: OkDto };
  /** Marks planned treatments done. */
  "POST /treatments/complete": { body: TreatmentCompleteInput; res: OkDto };
  /** Turns planned treatments into a ticket for a worker, linked to them. */
  "POST /treatments/ticket": { body: TreatmentTicketInput; res: TicketRefDto };
  "PUT /treatments/:id": { body: TreatmentInput; res: OkDto };
  "DELETE /treatments/:id": { res: OkDto };
  "GET /yields": { query: { season?: string; fieldId?: string }; res: YieldDto[] };
  "POST /yields": { body: YieldInput; res: IdDto };
  "PUT /yields/:id": { body: YieldInput; res: OkDto };
  "DELETE /yields/:id": { res: OkDto };
}
