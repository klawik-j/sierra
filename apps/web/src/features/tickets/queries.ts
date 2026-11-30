import { useOrgQuery } from "../../core/queries";

export const useTickets = () => useOrgQuery("/tickets", []);

export const useTicket = (id: string | undefined) => useOrgQuery("/tickets/:id", [{ id: id ?? "" }], { enabled: !!id, retry: false });
