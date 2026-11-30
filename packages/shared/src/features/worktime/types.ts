import type { AbsenceKind, DayKind } from "./enums";

/** One person's day: hours worked, or vacation / sick leave (then `minutes` is 0). */
export interface WorkDayDto {
  userId: string;
  date: string;
  kind: DayKind;
  minutes: number;
  note: string | null;
  /** Who saved it last; differs from `userId` when a manager corrected it. */
  updatedBy: string | null;
  updatedAt: string;
}

/** Time a person logged on one ticket on one day. */
export interface WorkTicketTimeDto {
  userId: string;
  date: string;
  ticketId: string;
  ticketKey: string;
  ticketTitle: string;
  minutes: number;
}

/** A day someone is away, as far as the caller may know: no note, and sick leave only for managers and the person. */
export interface AbsenceDto {
  userId: string;
  date: string;
  kind: AbsenceKind;
}

export interface WorkTimeDto {
  /** Full entries: the caller's own, or everyone's for managers. */
  days: WorkDayDto[];
  ticketTime: WorkTicketTimeDto[];
  /** Who is away in the range, across the whole team. */
  absences: AbsenceDto[];
}

export interface AbsenceResultDto {
  saved: string[];
  /** Days left untouched because hours were already recorded on them. */
  skipped: string[];
}
