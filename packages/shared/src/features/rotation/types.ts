/** What setting a crop on several fields did. */
export interface RotationFillDto {
  created: number;
  updated: number;
}

/** What copying a season did: crops created, on how many fields, and the fields left alone because they had crops. */
export interface RotationCopyDto {
  created: number;
  fields: number;
  skipped: number;
}

/** How many crops got the planned yield. */
export interface PlannedYieldDto {
  updated: number;
}
