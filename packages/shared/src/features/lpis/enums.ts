/**
 * What becomes of a declared parcel on import: linked to an existing field, made into a new field with its outline,
 * or left out.
 */
export const lpisActions = ["field", "create", "skip"] as const;
export type LpisAction = (typeof lpisActions)[number];

/** A parcel of the file against the season's application as imported before. `skipped`: left out last time. */
export const lpisStatuses = ["new", "changed", "unchanged", "skipped"] as const;
export type LpisStatus = (typeof lpisStatuses)[number];

/** What changed in a corrected application: the declared crop, the declared area, the outline. */
export const lpisChangeKinds = ["crop", "area", "shape"] as const;
export type LpisChange = (typeof lpisChangeKinds)[number];

/** File types the import takes: the GML itself, or a ZIP holding it. */
export const LPIS_FILE_EXTENSIONS = [".gml", ".xml", ".zip"] as const;

/** Bytes. A GML of a large farm is a few megabytes; the same limit as other uploads. */
export const LPIS_MAX_FILE_BYTES = 25 * 1024 * 1024;
