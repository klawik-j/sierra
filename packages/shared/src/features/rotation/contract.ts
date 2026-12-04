import type { PlannedYieldInput, RotationCopyInput, RotationFillInput } from "./schemas";
import type { PlannedYieldDto, RotationCopyDto, RotationFillDto } from "./types";

/**
 * Endpoints of one farm; paths are relative to `/api/o/:orgId`. The grid itself is read from `GET /crops` and
 * `GET /yields`; these change many crops at once.
 */
export interface RotationRoutes {
  /** One crop on several fields of a season. */
  "POST /rotation/fill": { body: RotationFillInput; res: RotationFillDto };
  /** A season's crops copied to another season. */
  "POST /rotation/copy": { body: RotationCopyInput; res: RotationCopyDto };
  /** One planned yield for every field growing a crop in a season. */
  "PUT /rotation/planned-yield": { body: PlannedYieldInput; res: PlannedYieldDto };
}
