import type { OkDto, IdDto } from "../../core/types";
import type { BootstrapDto } from "./types";
import type { OrgCreateInput, OrgInput } from "./schemas";

/** Endpoints outside a farm; the key holds the whole path. */
export interface FarmsRootRoutes {
  "POST /api/orgs": { body: OrgCreateInput; res: IdDto };
  "PATCH /api/o/:orgId": { body: Partial<OrgInput>; res: OkDto };
}

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. */
export interface FarmsRoutes {
  "GET /bootstrap": { res: BootstrapDto };
}
