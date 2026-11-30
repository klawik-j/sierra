import { useOrgQuery } from "../../core/queries";

export const useNotifications = () => useOrgQuery("/notifications", [], { refetchInterval: 60_000 });

export const useActivity = (limit = 20) => useOrgQuery("/activity", [{ limit }]);
