import type { SatelliteDatesDto, SatelliteImageDto } from "./types";

/** Endpoints of one farm; paths are relative to `/api/o/:orgId`. Sentinel-2 images of a field, view only. */
export interface SatelliteRoutes {
  /** Dates with a usable image of the field in a season (a harvest year; the current one when absent). */
  "GET /fields/:id/satellite": { query: { season?: string }; res: SatelliteDatesDto };
  /** Both index maps of one date, computed on first request and kept. The scene must be one the dates list returned for the field. */
  "GET /fields/:id/satellite/:sceneId": { res: SatelliteImageDto };
}
