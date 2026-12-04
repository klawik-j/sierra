import { useOrgQuery } from "../../core/queries";

/** Every product's stock; one query shared by the stock page, the product pages and the treatment form's product picker. */
export const useStock = () => useOrgQuery("/stock", []);

export const useStockDetail = (productId: string) => useOrgQuery("/stock/:productId", [{ productId }]);
