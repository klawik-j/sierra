import assert from "node:assert/strict";
import type { z } from "zod";

/** Parses and returns the normalised value; fails the test when the input is rejected. */
export function parsed<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  assert.ok(result.success, `expected to be accepted: ${JSON.stringify(input)}`);
  return result.data;
}

/** Rejected fields as "path:code", e.g. "details.year:too_small"; empty when the input is accepted. */
export function issues(schema: z.ZodType, input: unknown): string[] {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}:${i.code}`);
}

/** A string of `n` characters, for length limits. */
export const chars = (n: number) => "a".repeat(n);

/** What `assetDetailsInput` makes of an empty object: every detail is null. */
export const emptyDetails = { make: null, model: null, year: null, plate: null, vin: null, inspectionDue: null, insuranceDue: null, serviceDue: null, address: null, areaM2: null, usableAreaHa: null };
