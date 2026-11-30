import type { OkDto, IdDto } from "../../core/types";
import type { AssetContactInput, AssetInput, MeterReadingInput } from "./schemas";
import type { AssetDetailDto, AssetDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface AssetsRoutes {
  "GET /assets": { res: AssetDto[] };
  "GET /assets/:id": { res: AssetDetailDto };
  "POST /assets": { body: AssetInput; res: IdDto };
  "PATCH /assets/:id": { body: Partial<Omit<AssetInput, "kind">>; res: OkDto };
  "DELETE /assets/:id": { res: OkDto };
  "POST /assets/:id/cover": { body: { fileId: string }; res: OkDto };
  "POST /assets/:id/readings": { body: MeterReadingInput; res: IdDto };
  "DELETE /assets/:id/readings/:readingId": { res: OkDto };
  "PUT /assets/:id/contacts/:contactId": { body: Omit<AssetContactInput, "contactId">; res: OkDto };
  "DELETE /assets/:id/contacts/:contactId": { res: OkDto };
}
