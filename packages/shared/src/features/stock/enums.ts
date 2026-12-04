/**
 * What a farm enters about its stock besides purchases and treatments:
 * - `opening`: what was there at the start of a day, before Sierra knew of it (stan początkowy);
 * - `count`: what was counted at the end of a day (inwentaryzacja, korekta).
 * Both set the stock to the quantity entered; the difference from the records is the correction.
 */
export const stockEntryKinds = ["opening", "count"] as const;

export type StockEntryKind = (typeof stockEntryKinds)[number];

/** A line of a product's history: a purchase, a use in a done treatment, or an entry. */
export const stockMovementKinds = ["purchase", "use", ...stockEntryKinds] as const;

export type StockMovementKind = (typeof stockMovementKinds)[number];

/**
 * What needs attention, most urgent first:
 * - `negative`: more used than bought, so a purchase (or an opening stock) is probably missing;
 * - `expired`: still in stock past the register's use-up date, or withdrawn from the register: it may not be applied;
 * - `shortage`: planned treatments need more than is in stock;
 * - `low`: below the minimum the farm set for the product;
 * - `use_up`: in the register's sale-off or use-up period, to be used by its date;
 * - `unconverted`: purchase lines in a unit that does not convert to the product's were left out.
 */
export const stockWarnings = ["negative", "expired", "shortage", "low", "use_up", "unconverted"] as const;

export type StockWarning = (typeof stockWarnings)[number];
