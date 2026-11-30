import { useOrgQuery } from "../../core/queries";

export const useNotes = () => useOrgQuery("/notes", []);
