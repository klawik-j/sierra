import type { OkDto } from "../../core/types";
import type { AbsenceInput, WorkDayInput } from "./schemas";
import type { AbsenceResultDto, WorkTimeDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface WorktimeRoutes {
  "GET /worktime": { query: { from: string; to: string; userId?: string }; res: WorkTimeDto };
  "PUT /worktime/:userId/:date": { body: WorkDayInput; res: OkDto };
  "DELETE /worktime/:userId/:date": { res: OkDto };
  "POST /absences": { body: AbsenceInput; res: AbsenceResultDto };
  "DELETE /absences": { query: { userId: string; from: string; to: string }; res: { removed: number } };
}
