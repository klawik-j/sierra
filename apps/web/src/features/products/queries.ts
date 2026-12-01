import { useOrgQuery } from "../../core/queries";

/** Every product of the farm, archived ones included: old treatments still name them. */
export const useProducts = () => useOrgQuery("/products", []);
