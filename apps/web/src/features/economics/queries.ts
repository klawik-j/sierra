import { useOrg } from "../../core/org";
import { useOrgQuery } from "../../core/queries";

/** Every economics query is for owners and admins; for anyone else it does not run. */
const useAllowed = () => useOrg().can("economics.manage");

export const useEconomicsSettings = () => useOrgQuery("/economics/settings", [], { enabled: useAllowed() });

export const useReport = (season: number, enabled = true) => useOrgQuery("/economics/report", [{ season: String(season) }], { enabled: useAllowed() && enabled });

export const usePurchases = () => useOrgQuery("/purchases", [{}], { enabled: useAllowed() });

export const useCosts = (season?: number) => useOrgQuery("/costs", [{ season: season === undefined ? undefined : String(season) }], { enabled: useAllowed() });

export const useRevenues = (season?: number) => useOrgQuery("/revenues", [{ season: season === undefined ? undefined : String(season) }], { enabled: useAllowed() });

/** What every treatment of the farm cost; one query shared by every treatment list. */
export const useTreatmentCosts = () => useOrgQuery("/economics/treatment-costs", [{}], { enabled: useAllowed() });
