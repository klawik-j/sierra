import { can, type Actor } from "../../core/permissions";

/** Earliest day an employee may still add or correct their own hours: the 1st of the previous month. */
export function workDayWindowStart(today: string): string {
  const [year, month] = today.split("-").map(Number);
  return new Date(Date.UTC(year!, month! - 2, 1)).toISOString().slice(0, 10);
}

/**
 * Daily hours and leave feed payroll. People keep their own record from the 1st of the previous month
 * onwards (leave may lie in the future); anyone with `worktime.manage` can correct any day of any member.
 */
export function canEditWorkDay(a: Actor, userId: string, date: string, today: string) {
  if (can(a.role, "worktime.manage", a.settings)) return true;
  return a.userId === userId && date >= workDayWindowStart(today);
}
