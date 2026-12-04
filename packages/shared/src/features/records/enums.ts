/**
 * What a line of the plant protection record can lack (Implementing Reg. (EU) 2023/564, Annex, and art. 35 ust. 3 of
 * the Polish act): a spraying without a plant protection product, a product without its authorisation number, the start
 * time, the crop, the crop's EPPO code, the BBCH stage, the reason, the location (the field has neither agricultural parcels of the season's application nor cadastral parcels).
 */
export const recordGaps = ["product", "registrationNo", "startTime", "crop", "eppo", "bbch", "reason", "location"] as const;
export type RecordGap = (typeof recordGaps)[number];

/**
 * `missing`: the record lacks an item the law asks for and the farm can fill in. `note`: the item cannot be given (a
 * catch crop or the farm's own crop has no EPPO code), so the line names the crop instead.
 */
export const recordGapSeverity: Record<RecordGap, "missing" | "note"> = {
  product: "missing",
  registrationNo: "missing",
  startTime: "missing",
  crop: "missing",
  eppo: "note",
  bbch: "missing",
  reason: "missing",
  location: "missing",
};
