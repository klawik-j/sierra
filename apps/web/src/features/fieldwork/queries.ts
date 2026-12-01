import { useOrgQuery } from "../../core/queries";

type Filter = { season?: number; fieldId?: string };

const query = (f: Filter) => ({ season: f.season === undefined ? undefined : String(f.season), fieldId: f.fieldId });

export const useCrops = (f: Filter = {}) => useOrgQuery("/crops", [query(f)]);

export const useTreatments = (f: Filter & { ticketId?: string } = {}, enabled = true) => useOrgQuery("/treatments", [{ ...query(f), ticketId: f.ticketId }], { enabled });

export const useYields = (f: Filter = {}) => useOrgQuery("/yields", [query(f)]);
