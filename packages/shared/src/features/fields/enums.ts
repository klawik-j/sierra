/** Where a parcel's area comes from: the land register (official) or our own calculation from its boundary. */
export const parcelAreaSources = ["registry", "computed"] as const;

export type ParcelAreaSource = (typeof parcelAreaSources)[number];

/** How a field's boundary was made: merged from its parcels, or drawn / edited by hand. */
export const fieldBoundarySources = ["parcels", "manual"] as const;

export type FieldBoundarySource = (typeof fieldBoundarySources)[number];

/** An area inside a field that is not treated: drawn as a shape, or a strip of a given width along a drawn line (a buffer). */
export const exclusionKinds = ["area", "buffer"] as const;

export type ExclusionKind = (typeof exclusionKinds)[number];
