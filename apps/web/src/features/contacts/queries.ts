import { useOrgQuery } from "../../core/queries";

export const useContacts = () => useOrgQuery("/contacts", []);
