import { useOrgQuery } from "../../core/queries";

/** Land data (boundary, areas, soil classes) of every field; the fields themselves are assets (`useAssets`). */
export const useFields = () => useOrgQuery("/fields", []);

export const useField = (id: string | undefined) => useOrgQuery("/fields/:id", [{ id: id ?? "" }], { enabled: !!id, retry: false });
