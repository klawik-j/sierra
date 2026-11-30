import { useOrgQuery } from "../../core/queries";

export const useInvitations = (enabled: boolean) => useOrgQuery("/invitations", [], { enabled });
