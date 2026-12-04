/** What the farm applies to its fields. Purchases (KSeF) will point at the same products later. */
export const productKinds = ["fertilizer", "plant_protection", "seed", "other"] as const;

export type ProductKind = (typeof productKinds)[number];

/**
 * The unit a product is counted in: doses are this unit per hectare, quantities and (later) prices are in this unit.
 * `su` is a seed unit (jednostka siewna), how maize, hybrid rapeseed and sugar beet seed are sold.
 */
export const productUnits = ["l", "ml", "kg", "g", "t", "su"] as const;

export type ProductUnit = (typeof productUnits)[number];

/**
 * Where a product of the official register (Rejestr środków ochrony roślin, MRiRW) stands on a day:
 * - `authorised`: the authorisation is valid;
 * - `sale_off`: the authorisation has ended, but stock may still be sold and used (okres na sprzedaż);
 * - `use_up`: no longer sold, but stock may still be used (okres na zużycie);
 * - `expired`: past the use-up date, it may not be used;
 * - `withdrawn`: no longer in the register at all; Sierra keeps the last data it saw.
 */
export const registerStatuses = ["authorised", "sale_off", "use_up", "expired", "withdrawn"] as const;

export type RegisterStatus = (typeof registerStatuses)[number];

/** Units the register's labels give a dose per hectare in. */
export const registerDoseUnits = ["l", "ml", "kg", "g"] as const;

export type RegisterDoseUnit = (typeof registerDoseUnits)[number];
