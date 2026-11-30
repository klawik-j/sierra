import type { OkDto, IdDto } from "../../core/types";
import type { ContactDto } from "./types";
import type { ContactInput } from "./schemas";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface ContactsRoutes {
  "GET /contacts": { res: ContactDto[] };
  "POST /contacts": { body: ContactInput; res: IdDto };
  "PATCH /contacts/:id": { body: Partial<ContactInput>; res: OkDto };
  "DELETE /contacts/:id": { res: OkDto };
}
