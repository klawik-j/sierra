import { z } from "zod";
import { day, id, idList, isoDate, opt } from "../../core/schemas";
import { cropCodes, cropRoles, treatmentKinds, yieldOutputs, yieldUnits } from "./enums";

/** A season is named by its harvest year: wheat sown in September 2026 belongs to season 2027. */
export const season = z.number().int().min(1990).max(2100);
const hectares = z.number().gt(0).max(100000);
const nullable = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? null);
const ref = id.nullish().transform((v) => v || null);

const cropFields = z.object({
  fieldId: id,
  season,
  crop: z.enum(cropCodes),
  /** The farm's own name; required for `other`, optional otherwise (e.g. "pszenica na paszę"). */
  name: opt(80),
  variety: opt(80),
  role: z.enum(cropRoles).default("main"),
  /** Hectares when the crop covers only part of the field; empty means the whole field. */
  areaHa: nullable(hectares),
  notes: opt(2000),
});

const nameForOther = (value: { crop?: string; name?: string | null }, ctx: z.RefinementCtx) => {
  if (value.crop === "other" && !value.name) ctx.addIssue({ code: "custom", path: ["name"], message: "Name the crop" });
};

export const cropInput = cropFields.superRefine(nameForOther);

/** A crop stays on its field; everything else can be corrected. */
export const cropUpdate = cropFields.omit({ fieldId: true }).superRefine(nameForOther);

/** One product used in a treatment. Give the dose per hectare, the total, or both; the missing one is worked out from the area. */
export const treatmentLineInput = z
  .object({
    productId: id,
    /** Product units per hectare (l/ha, kg/ha, ...). */
    dose: nullable(z.number().gt(0).max(1e6)),
    /** Product units in total. */
    quantity: nullable(z.number().gt(0).max(1e9)),
  })
  .superRefine((value, ctx) => {
    if (value.dose === null && value.quantity === null) ctx.addIssue({ code: "custom", path: ["dose"], message: "Give the dose or the total" });
  });

export const treatmentInput = z.object({
  fieldId: id,
  /** The crop it was done for. Its season wins over `season`. */
  cropId: ref,
  season,
  kind: z.enum(treatmentKinds),
  date: day,
  /** HH:MM, when it matters (spraying near bees, the time the record asks for). */
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullish()
    .transform((v) => v || null),
  areaHa: hectares,
  ticketId: ref,
  /** Machines used: tractor, sprayer, seeder, ... */
  machineIds: idList,
  /** Who did the work; the person recording it when empty. */
  performedBy: ref,
  /** Spraying: the pest, disease or weed it was against (przyczyna zastosowania). */
  reason: opt(300),
  /** Spraying: growth stage of the crop on the BBCH scale. */
  bbch: nullable(z.number().int().min(0).max(99)),
  /** Spraying: litres of spray liquid per hectare. */
  waterLPerHa: nullable(z.number().gt(0).max(5000)),
  notes: opt(5000),
  products: z.array(treatmentLineInput).max(20).default([]),
});

export const yieldInput = z.object({
  fieldId: id,
  cropId: ref,
  season,
  date: isoDate,
  /** Hectares harvested. */
  areaHa: hectares,
  /** Total harvested, in `unit`. */
  quantity: z.number().gt(0).max(1e9),
  unit: z.enum(yieldUnits),
  output: z.enum(yieldOutputs).default("main"),
  moisturePct: nullable(z.number().min(0).max(100)),
  ticketId: ref,
  notes: opt(2000),
});

export type CropInput = z.input<typeof cropInput>;

export type CropUpdate = z.input<typeof cropUpdate>;

export type TreatmentLineInput = z.input<typeof treatmentLineInput>;

export type TreatmentInput = z.input<typeof treatmentInput>;

export type YieldInput = z.input<typeof yieldInput>;
