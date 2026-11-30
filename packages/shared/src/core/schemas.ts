import { z } from "zod";

/**
 * A string that ends up in the database. PostgreSQL cannot store the NUL character in text, so it is refused here
 * as invalid input instead of failing in the query. Passwords are hashed, not stored, and do not need it.
 */
export const text = () => z.string().regex(/^[^\0]*$/);
export const req = (max: number) => text().trim().min(1).max(max);
/** Optional text: empty string / undefined / null all normalise to null. */
export const opt = (max: number) =>
  text()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
/** A calendar day written as YYYY-MM-DD. The day has to exist: 31 February and month 13 are refused, 29 February only passes in a leap year. */
export const day = z.iso.date();
/** Whether `value` is a day that `day` accepts; for days that arrive outside a request body (URL, query string). */
export const isCalendarDay = (value: unknown): value is string => day.safeParse(value).success;
export const isoDate = day.nullish().transform((v) => v || null);
export const id = text().min(1).max(64);
export const idList = z.array(id).max(50).default([]);
export const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(200));
export const password = z.string().min(8).max(200);
