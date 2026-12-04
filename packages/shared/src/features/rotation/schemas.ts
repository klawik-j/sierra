import { z } from "zod";
import { id, opt } from "../../core/schemas";
import { cropCodes, cropRoles, season, yieldUnits } from "../fieldwork";

const fieldIds = z.array(id).min(1).max(1000);
const plannedYield = z
  .number()
  .gt(0)
  .max(1e6)
  .nullish()
  .transform((v) => v ?? null);

const nameForOther = (value: { crop?: string; name?: string | null }, ctx: z.RefinementCtx) => {
  if (value.crop === "other" && !value.name) ctx.addIssue({ code: "custom", path: ["name"], message: "Name the crop" });
};

/**
 * One crop set on several fields of a season at once ("fill down a column"). A field that already has a crop of the
 * same role in the season gets it changed; the others get a new crop. The variety is set as given; a planned yield
 * left empty keeps a field's own plan when its crop stays the same.
 */
export const rotationFillInput = z
  .object({
    season,
    fieldIds,
    crop: z.enum(cropCodes),
    name: opt(80),
    variety: opt(80),
    role: z.enum(cropRoles).default("main"),
    plannedYield,
    plannedUnit: z.enum(yieldUnits).default("t"),
  })
  .superRefine(nameForOther);

/**
 * Copies the crops of one season to another (usually the next) for the fields given, or for every field with crops in
 * `from`. Fields that already have a crop in `to` are left as they are.
 */
export const rotationCopyInput = z
  .object({
    from: season,
    to: season,
    fieldIds: z
      .array(id)
      .max(1000)
      .nullish()
      .transform((v) => v ?? null),
  })
  .superRefine((value, ctx) => {
    if (value.from === value.to) ctx.addIssue({ code: "custom", path: ["to"], message: "Pick another season" });
  });

/** The same planned yield for every field growing a crop in a season (null clears the plans). */
export const plannedYieldInput = z
  .object({
    season,
    crop: z.enum(cropCodes),
    /** For `other`: which of the farm's own crops. */
    name: opt(80),
    plannedYield,
    plannedUnit: z.enum(yieldUnits).default("t"),
  })
  .superRefine(nameForOther);

export type RotationFillInput = z.input<typeof rotationFillInput>;
export type RotationCopyInput = z.input<typeof rotationCopyInput>;
export type PlannedYieldInput = z.input<typeof plannedYieldInput>;
