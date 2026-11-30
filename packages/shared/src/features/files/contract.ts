import type { OkDto } from "../../core/types";
import type { FileDto } from "./types";
import type { FileUpdateInput } from "./schemas";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface FilesRoutes {
  /** `multipart/form-data`: text fields `ownerType`, `ownerId`, `tag`, `caption`, then one `file` part. */
  "POST /files": { res: FileDto };
  "PATCH /files/:id": { body: Partial<FileUpdateInput>; res: OkDto };
  "DELETE /files/:id": { res: OkDto };
}
