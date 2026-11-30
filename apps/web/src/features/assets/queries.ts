import { useOrgQuery } from "../../core/queries";

export const useAssets = () => useOrgQuery("/assets", []);

export const useAsset = (id: string | undefined) => useOrgQuery("/assets/:id", [{ id: id ?? "" }], { enabled: !!id, retry: false });
