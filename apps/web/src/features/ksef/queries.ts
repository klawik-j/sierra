import { useOrg } from "../../core/org";
import { useOrgQuery } from "../../core/queries";

/** Owners and admins only, as everything about money. */
const useAllowed = () => useOrg().can("economics.manage");

/** The connection; asked again every few seconds while a sync runs, so the screen sees it finish. */
export const useKsefStatus = () =>
  useOrgQuery("/ksef", [], {
    enabled: useAllowed(),
    refetchInterval: (q) => (q.state.data?.syncing ? 3000 : false),
  });

export const useKsefInvoices = (status?: string) => useOrgQuery("/ksef/invoices", [{ status }], { enabled: useAllowed() });

export const useKsefInvoice = (id: string) => useOrgQuery("/ksef/invoices/:id", [{ id }], { enabled: useAllowed() });
