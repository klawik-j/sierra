import { z } from "zod";
import { absenceKinds, dayKinds } from "./enums";
import { opt, day, id } from "../../core/schemas";

/** One day: hours worked (independent of time logged on tickets), or a day of vacation / sick leave (no hours). */
export const workDayInput = z
  .object({ kind: z.enum(dayKinds).default("work"), minutes: z.number().int().min(0).max(24 * 60).default(0), note: opt(300) })
  .superRefine((value, ctx) => {
    if (value.kind === "work" && value.minutes < 1) ctx.addIssue({ code: "too_small", origin: "number", minimum: 1, inclusive: true, path: ["minutes"], message: "Hours are required for a working day" });
  })
  .transform((value) => (value.kind === "work" ? value : { ...value, minutes: 0 }));

/** Vacation or sick leave over a range of days. */
export const absenceInput = z.object({
  userId: id,
  kind: z.enum(absenceKinds),
  from: day,
  to: day,
  /** Skip Saturdays and Sundays inside the range. */
  weekdaysOnly: z.boolean().default(true),
  note: opt(300),
});

export type WorkDayInput = z.input<typeof workDayInput>;

export type AbsenceInput = z.input<typeof absenceInput>;
