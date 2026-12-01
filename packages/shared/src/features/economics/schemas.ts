import { z } from "zod";
import { day, id, opt } from "../../core/schemas";
import { cropCodes, season, yieldOutputs, yieldUnits } from "../fieldwork";
import { productUnits } from "../products";
import { costBases, costCategories, harvestRevenueKinds, revenueKinds } from "./enums";

/** Whole grosze. */
export const money = z.number().int().min(0).max(100_000_000_000);
const ref = id.nullish().transform((v) => v || null);
const nullable = <T extends z.ZodType>(schema: T) => schema.nullish().transform((v) => v ?? null);

export const economicsSettingsInput = z.object({ costBasis: z.enum(costBases) });

/** Both amounts of a document line: which one counts depends on the farm's VAT status (`costBasis`). */
const amounts = {
  netAmount: money,
  /** "23", "8", "5", "0", "7rr", "zw"; KSeF codes fit too. Empty when the document shows none. */
  vatRate: opt(10),
  grossAmount: money,
};

/** One line of a purchase: what was bought, how much, for how much. The quantity may be in another unit of the same kind as the product's (t for a product in kg). */
export const purchaseLineInput = z.object({
  productId: id,
  /** The line as the document writes it, e.g. "Roundup 360 Plus 20L". */
  description: opt(300),
  quantity: z.number().gt(0).max(1e9),
  unit: z.enum(productUnits),
  ...amounts,
});

/** A purchase document (invoice, receipt) typed in by hand. Imported ones (KSeF) will have the same shape. */
export const purchaseInput = z.object({
  date: day,
  /** The seller as the document names it. */
  counterparty: opt(200),
  /** The seller in the farm's contacts, when it is one. */
  contactId: ref,
  documentNo: opt(80),
  notes: opt(2000),
  lines: z.array(purchaseLineInput).min(1).max(100),
});

/**
 * What a cost or a revenue belongs to:
 * - a field (`fieldId`), optionally one of its crops (`cropId`; then the crop's season wins);
 * - every field growing a crop in the season (`crop`, and `cropName` for `other`);
 * - nothing: the whole farm, spread over the season's cropped hectares in the report.
 */
const target = {
  fieldId: ref,
  cropId: ref,
  crop: nullable(z.enum(cropCodes)),
  cropName: opt(80),
};

function checkTarget(value: { fieldId?: string | null; cropId?: string | null; crop?: string | null; cropName?: string | null }, ctx: z.RefinementCtx) {
  if (value.cropId && !value.fieldId) ctx.addIssue({ code: "custom", path: ["fieldId"], message: "A crop is chosen on its field" });
  if (value.fieldId && value.crop) ctx.addIssue({ code: "custom", path: ["crop"], message: "Either a field or a crop across fields" });
  if (value.crop === "other" && !value.cropName) ctx.addIssue({ code: "custom", path: ["cropName"], message: "Name the crop" });
}

const document = {
  date: day,
  season,
  /** What it was, in the farm's words. */
  description: opt(300),
  counterparty: opt(200),
  contactId: ref,
  documentNo: opt(80),
  notes: opt(2000),
  ...amounts,
};

export const costInput = z
  .object({ category: z.enum(costCategories), ...document, ...target })
  .superRefine(checkTarget);

export const revenueInput = z
  .object({
    kind: z.enum(revenueKinds),
    ...document,
    ...target,
    /** Sale and valuation: what was harvested (grain, straw), how much, in which unit. */
    output: nullable(z.enum(yieldOutputs)),
    quantity: nullable(z.number().gt(0).max(1e9)),
    unit: nullable(z.enum(yieldUnits)),
  })
  .superRefine((value, ctx) => {
    checkTarget(value, ctx);
    if (!harvestRevenueKinds.includes(value.kind)) return;
    // A sale values the whole season's harvest of its crop, so it names the crop, not a field.
    if (!value.crop) ctx.addIssue({ code: "custom", path: ["crop"], message: "Name the crop sold" });
    if (value.fieldId) ctx.addIssue({ code: "custom", path: ["fieldId"], message: "A sale belongs to a crop, not a field" });
    if (value.quantity === null) ctx.addIssue({ code: "custom", path: ["quantity"], message: "Give the quantity" });
    if (value.unit === null) ctx.addIssue({ code: "custom", path: ["unit"], message: "Give the unit" });
  })
  .transform((value) =>
    harvestRevenueKinds.includes(value.kind) ? { ...value, output: value.output ?? ("main" as const) } : { ...value, output: null, quantity: null, unit: null },
  );

export type EconomicsSettingsInput = z.input<typeof economicsSettingsInput>;

export type PurchaseLineInput = z.input<typeof purchaseLineInput>;

export type PurchaseInput = z.input<typeof purchaseInput>;

export type CostInput = z.input<typeof costInput>;

export type RevenueInput = z.input<typeof revenueInput>;
