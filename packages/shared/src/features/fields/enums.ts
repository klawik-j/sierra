/** Where a parcel's area comes from: the land register (official) or our own calculation from its boundary. */
export const parcelAreaSources = ["registry", "computed"] as const;

export type ParcelAreaSource = (typeof parcelAreaSources)[number];

/** How a field's boundary was made: merged from its parcels, or drawn / edited by hand (not built yet). */
export const fieldBoundarySources = ["parcels", "manual"] as const;

export type FieldBoundarySource = (typeof fieldBoundarySources)[number];
