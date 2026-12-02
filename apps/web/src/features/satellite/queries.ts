import { useOrgQuery } from "../../core/queries";

/** Dates of a season; asked again every 1.5 s while the server is still checking dates for cloud. */
export const useSatelliteDates = (fieldId: string, season: number, enabled: boolean) =>
  useOrgQuery("/fields/:id/satellite", [{ id: fieldId }, { season: String(season) }], {
    enabled,
    refetchInterval: (q) => (q.state.data && q.state.data.pending > 0 && !q.state.error ? 1500 : false),
    // A season's list does not change while the page is open, except while dates are being checked.
    staleTime: 5 * 60_000,
  });

/** Both index maps of one date. They never change once computed. */
export const useSatelliteImage = (fieldId: string, sceneId: string | null) =>
  useOrgQuery("/fields/:id/satellite/:sceneId", [{ id: fieldId, sceneId: sceneId ?? "" }], { enabled: !!sceneId, staleTime: Infinity, retry: 1 });
