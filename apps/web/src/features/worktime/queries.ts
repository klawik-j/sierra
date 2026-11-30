import { useOrgQuery } from "../../core/queries";

/** Daily totals and per-ticket time for a date range; `userId` narrows it to one person (managers only — others always get their own). */
export const useWorkTime = (from: string, to: string, userId?: string) => useOrgQuery("/worktime", [{ from, to, userId }]);
