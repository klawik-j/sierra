import type { AuthRootRoutes } from "./features/auth";
import type { FarmsRootRoutes, FarmsRoutes } from "./features/farms";
import type { TeamRootRoutes, TeamRoutes } from "./features/team";
import type { TicketsRoutes } from "./features/tickets";
import type { NotificationsRoutes } from "./features/notifications";
import type { AssetsRoutes } from "./features/assets";
import type { FieldsRoutes } from "./features/fields";
import type { FieldworkRoutes } from "./features/fieldwork";
import type { LpisRoutes } from "./features/lpis";
import type { ProductsRoutes } from "./features/products";
import type { RecordsRoutes } from "./features/records";
import type { RotationRoutes } from "./features/rotation";
import type { SatelliteRoutes } from "./features/satellite";
import type { EconomicsRoutes } from "./features/economics";
import type { StockRoutes } from "./features/stock";
import type { KsefRoutes } from "./features/ksef";
import type { ContactsRoutes } from "./features/contacts";
import type { NotesRoutes } from "./features/notes";
import type { WorktimeRoutes } from "./features/worktime";
import type { FilesRoutes } from "./features/files";

/**
 * The API contract: every JSON endpoint, keyed "METHOD /path/:param".
 *
 *   body   what the client sends (POST, PATCH, PUT); the server still parses it with the zod schema
 *   query  query-string values (GET, DELETE)
 *   res    what the server answers
 *
 * Each feature lists its endpoints in `features/<feature>/contract.ts`; the two tables below put them together.
 *
 * The API registers its handlers from these keys and the web app calls them through these keys,
 * so a path, a field or an answer that changes on one side fails `npm run typecheck` on the other.
 */

/** Endpoints outside a farm. Paths are complete. */
export interface RootRoutes extends AuthRootRoutes, FarmsRootRoutes, TeamRootRoutes {
  "GET /api/health": { res: { ok: true; db: string; storage: string } };
}

/** Endpoints of one farm. Paths are relative to `/api/o/:orgId`. */
export interface OrgRoutes extends FarmsRoutes, TeamRoutes, TicketsRoutes, NotificationsRoutes, AssetsRoutes, FieldsRoutes, LpisRoutes, SatelliteRoutes, FieldworkRoutes, RotationRoutes, ProductsRoutes, RecordsRoutes, EconomicsRoutes, StockRoutes, KsefRoutes, ContactsRoutes, NotesRoutes, WorktimeRoutes, FilesRoutes {}
