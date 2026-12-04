import { z } from "zod";
import { id, opt, req } from "../../core/schemas";
import { cropCodes, season } from "../fieldwork";
import { lpisActions } from "./enums";
import { GML_LIMITS } from "./gml";

/**
 * What to do with one parcel of the file: link it to a field (`fieldId`), make a new field of it (`name`, by default
 * its designation and crop), or leave it out. `crop` is the parcel's crop in Sierra's list as the farmer confirmed it;
 * `setCrop` sets it as the season's main crop of a field that has none yet.
 */
export const lpisDecisionInput = z
  .object({
    designation: req(GML_LIMITS.designationLength + 6),
    action: z.enum(lpisActions),
    fieldId: id.nullish().transform((v) => v || null),
    name: opt(120),
    crop: z
      .enum(cropCodes)
      .nullish()
      .transform((v) => v ?? null),
    setCrop: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.action === "field" && !value.fieldId) ctx.addIssue({ code: "custom", path: ["fieldId"], message: "Pick the field" });
  });

/** The import: the season (the application year, which is the harvest year) and a decision per parcel of the file. */
export const lpisImportInput = z.object({
  season,
  decisions: z.array(lpisDecisionInput).max(GML_LIMITS.parcels),
});

/** Moves an imported parcel to another field. */
export const lpisParcelInput = z.object({ fieldId: id });

export type LpisDecisionInput = z.input<typeof lpisDecisionInput>;
export type LpisImportInput = z.input<typeof lpisImportInput>;
export type LpisParcelInput = z.input<typeof lpisParcelInput>;
