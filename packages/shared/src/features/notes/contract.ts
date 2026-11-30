import type { OkDto, IdDto } from "../../core/types";
import type { NoteDto } from "./types";
import type { NoteInput } from "./schemas";
import type { TicketRefDto } from "../tickets";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface NotesRoutes {
  "GET /notes": { res: NoteDto[] };
  "POST /notes": { body: NoteInput; res: IdDto };
  "PATCH /notes/:id": { body: Partial<NoteInput>; res: OkDto };
  "DELETE /notes/:id": { res: OkDto };
  "POST /notes/:id/convert": { res: TicketRefDto };
}
