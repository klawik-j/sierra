import type { OkDto } from "../../core/types";
import type { LpisParcelInput } from "./schemas";
import type { LpisImportDto, LpisImportResultDto, LpisParcelDto, LpisPreviewDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface LpisRoutes {
  /** Seasons with an imported application, newest first. */
  "GET /lpis/imports": { res: LpisImportDto[] };
  "GET /lpis/parcels": { query: { season?: string; fieldId?: string }; res: LpisParcelDto[] };
  /** `multipart/form-data`: text field `season`, then one `file` part (.gml, .xml or a .zip holding one). Nothing is saved. */
  "POST /lpis/preview": { res: LpisPreviewDto };
  /** `multipart/form-data`: text field `data` (JSON `LpisImportInput`), then the same `file` part as the preview. */
  "POST /lpis/import": { res: LpisImportResultDto };
  "PATCH /lpis/parcels/:id": { body: LpisParcelInput; res: OkDto };
  "DELETE /lpis/parcels/:id": { res: OkDto };
  /** Removes the season's imported application from Sierra; the fields stay. */
  "DELETE /lpis/imports/:season": { res: OkDto };
}
