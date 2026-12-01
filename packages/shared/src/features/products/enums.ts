/** What the farm applies to its fields. Purchases (KSeF) will point at the same products later. */
export const productKinds = ["fertilizer", "plant_protection", "seed", "other"] as const;

export type ProductKind = (typeof productKinds)[number];

/**
 * The unit a product is counted in: doses are this unit per hectare, quantities and (later) prices are in this unit.
 * `su` is a seed unit (jednostka siewna), how maize, hybrid rapeseed and sugar beet seed are sold.
 */
export const productUnits = ["l", "ml", "kg", "g", "t", "su"] as const;

export type ProductUnit = (typeof productUnits)[number];
