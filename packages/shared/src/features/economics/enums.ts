/**
 * Which amount of a document counts: a farm that is an active VAT payer reclaims the VAT, so its costs and revenues are net;
 * a flat-rate farmer (rolnik ryczałtowy) cannot reclaim it and keeps the 7% flat-rate refund on sales, so gross counts.
 */
export const costBases = ["net", "gross"] as const;

export type CostBasis = (typeof costBases)[number];

/** Costs that are not a product applied to a field. Products are priced through purchases and counted by their kind. */
export const costCategories = ["services", "fuel", "labour", "repairs", "drying", "rent", "insurance", "tax", "other"] as const;

export type CostCategory = (typeof costCategories)[number];

/**
 * - `sale`: a crop sold, with its quantity; its price per unit values the season's harvest of that crop.
 * - `valuation`: harvest kept on the farm (feed, own seed, stock) valued at a price the farm sets; counts like a sale.
 * - `subsidy`: payments such as direct payments (dopłaty bezpośrednie), per hectare.
 * - `other`: other income tied to the land.
 */
export const revenueKinds = ["sale", "valuation", "subsidy", "other"] as const;

export type RevenueKind = (typeof revenueKinds)[number];

/** Kinds that carry a crop and a quantity, and value the harvest. */
export const harvestRevenueKinds: readonly RevenueKind[] = ["sale", "valuation"];

/** Where a document came from. Step 4 imports purchase invoices from KSeF; until then everything is typed in. */
export const documentSources = ["manual", "ksef"] as const;

export type DocumentSource = (typeof documentSources)[number];

/** VAT rates offered in the forms. Stored as text, because KSeF writes rates as codes ("23", "8", "zw", "np I", ...). */
export const vatRates = ["23", "8", "5", "0", "7rr", "zw"] as const;

export type VatRate = (typeof vatRates)[number];

/** What the report's costs are grouped by: the product kinds (priced through purchases), then the other cost categories. */
export const reportCostKeys = ["fertilizer", "plant_protection", "seed", "other_products", ...costCategories] as const;

export type ReportCostKey = (typeof reportCostKeys)[number];
