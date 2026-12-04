import type { TreatmentStatus } from "@sierra/shared";
import { useOrgQuery } from "../../core/queries";

type Filter = { season?: number; fieldId?: string };

const query = (f: Filter) => ({ season: f.season === undefined ? undefined : String(f.season), fieldId: f.fieldId });

export const useCrops = (f: Filter = {}) => useOrgQuery("/crops", [query(f)]);

export const useTreatments = (f: Filter & { ticketId?: string; status?: TreatmentStatus } = {}, enabled = true) => useOrgQuery("/treatments", [{ ...query(f), ticketId: f.ticketId, status: f.status }], { enabled });

export const useYields = (f: Filter = {}) => useOrgQuery("/yields", [query(f)]);
