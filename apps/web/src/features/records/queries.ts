import { useOrgQuery } from "../../core/queries";
import type { RecordPeriod } from "./period";

export const useProtectionRecord = (p: RecordPeriod) => useOrgQuery("/records/protection", [p.season !== null ? { season: String(p.season) } : { from: p.from!, to: p.to! }]);

export const useFieldCard = (id: string, season: number) => useOrgQuery("/records/fields/:id", [{ id }, { season: String(season) }]);
