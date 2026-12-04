import { z } from "zod";
import { day, id, idList, isoDate, opt } from "../../core/schemas";
import { ticketCreateInput } from "../tickets";
import { cropCodes, cropRoles, treatmentKinds, treatmentStatuses, yieldOutputs, yieldUnits } from "./enums";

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
  /** The yield the farm plans per hectare (main output), in `plannedUnit`; empty: no plan. */
  plannedYield: nullable(z.number().gt(0).max(1e6)),
  plannedUnit: z.enum(yieldUnits).default("t"),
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

const startTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .nullish()
  .transform((v) => v || null);

export const treatmentInput = z.object({
  fieldId: id,
  /** The crop it was done for. Its season wins over `season`. */
  cropId: ref,
  season,
  kind: z.enum(treatmentKinds),
  /** `planned`: work to do (needs `fieldwork.plan`); its day may be ahead and nobody has done it yet. */
  status: z.enum(treatmentStatuses).default("done"),
  date: day,
  /** HH:MM, when it matters (spraying near bees, the time the record asks for). */
  startTime,
  areaHa: hectares,
  ticketId: ref,
  /** Machines used: tractor, sprayer, seeder, ... */
  machineIds: idList,
  /** Who did the work; the person recording it when empty. Nobody yet for a planned treatment. */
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

/** One field of a treatment recorded on several fields at once: a record of its own, with the field's crop and area. */
export const treatmentTargetInput = z.object({
  /** Editing a group: the record this field already has. */
  id: id.optional(),
  fieldId: id,
  cropId: ref,
  season,
  areaHa: hectares,
  /** This field's own amounts, kept exactly (an untouched record of a group being edited); else the shared lines apply. */
  products: z.array(treatmentLineInput).max(20).optional(),
});

const distinct = (values: string[]) => new Set(values).size === values.length;

/**
 * One form, many fields: everything but the field, its crop and its area is shared. Saved as one treatment per field
 * (the record and the economics are per field) under a common group id. A shared line's dose applies to every field;
 * a total without a dose is spread over the fields by area.
 */
export const treatmentBatchInput = treatmentInput
  .omit({ fieldId: true, cropId: true, season: true, areaHa: true })
  .extend({ fields: z.array(treatmentTargetInput).min(1).max(200) })
  .superRefine((value, ctx) => {
    if (!distinct(value.fields.map((f) => f.fieldId))) ctx.addIssue({ code: "custom", path: ["fields"], message: "A field is listed twice" });
    if (!distinct(value.fields.flatMap((f) => (f.id ? [f.id] : [])))) ctx.addIssue({ code: "custom", path: ["fields"], message: "A record is listed twice" });
  });

/**
 * Marks planned treatments done: the day, who did it, and what the work turned out to be. The spraying record fields
 * that are left out keep what the plan said. `products` replaces every record's lines (doses shared, a total spread by
 * area); without it each record keeps its own, and a changed area recalculates the totals from the doses.
 */
export const treatmentCompleteInput = z.object({
  ids: z
    .array(id)
    .min(1)
    .max(200)
    .refine(distinct, { message: "A treatment is listed twice" }),
  date: day,
  performedBy: ref,
  startTime,
  reason: opt(300),
  bbch: nullable(z.number().int().min(0).max(99)),
  waterLPerHa: nullable(z.number().gt(0).max(5000)),
  areas: z.array(z.object({ id, areaHa: hectares })).max(200).default([]),
  products: z.array(treatmentLineInput).max(20).optional(),
});

/** Hands planned treatments to a worker: a new ticket linked to them. */
export const treatmentTicketInput = z.object({
  treatmentIds: z
    .array(id)
    .min(1)
    .max(200)
    .refine(distinct, { message: "A treatment is listed twice" }),
  ticket: ticketCreateInput,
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

export type TreatmentTargetInput = z.input<typeof treatmentTargetInput>;

export type TreatmentBatchInput = z.input<typeof treatmentBatchInput>;

export type TreatmentCompleteInput = z.input<typeof treatmentCompleteInput>;

export type TreatmentTicketInput = z.input<typeof treatmentTicketInput>;

export type YieldInput = z.input<typeof yieldInput>;
