import type { OkDto, IdDto } from "../../core/types";
import type { CategoryInput, ChecklistItemInput, ChecklistItemUpdate, CommentInput, TicketCreateInput, TicketInput, TimeLogInput } from "./schemas";
import type { TicketDetailDto, TicketDto, TicketRefDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface TicketsRoutes {
  "POST /categories": { body: CategoryInput; res: IdDto };
  "PATCH /categories/:id": { body: CategoryInput; res: OkDto };
  "DELETE /categories/:id": { res: OkDto };
  "GET /tickets": { res: TicketDto[] };
  "GET /tickets/:id": { res: TicketDetailDto };
  "POST /tickets": { body: TicketCreateInput; res: TicketRefDto };
  "PATCH /tickets/:id": { body: Partial<TicketInput>; res: OkDto };
  "DELETE /tickets/:id": { res: OkDto };
  "POST /tickets/:id/comments": { body: CommentInput; res: IdDto };
  "DELETE /tickets/:id/comments/:subId": { res: OkDto };
  "POST /tickets/:id/checklist": { body: ChecklistItemInput; res: IdDto };
  "PATCH /tickets/:id/checklist/:subId": { body: Partial<ChecklistItemUpdate>; res: OkDto };
  "DELETE /tickets/:id/checklist/:subId": { res: OkDto };
  "POST /tickets/:id/time": { body: TimeLogInput; res: IdDto };
  "DELETE /tickets/:id/time/:subId": { res: OkDto };
}
