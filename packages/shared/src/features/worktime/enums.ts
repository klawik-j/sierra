

/** What a person's calendar day was: worked hours, or a day of leave. */
export const dayKinds = ["work", "vacation", "sick"] as const;

export type DayKind = (typeof dayKinds)[number];

export const absenceKinds = ["vacation", "sick"] as const;

export type AbsenceKind = (typeof absenceKinds)[number];

/** Leave can be planned ahead, but not further than this many days. */
export const ABSENCE_MAX_DAYS_AHEAD = 366;
