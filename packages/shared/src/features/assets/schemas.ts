import { z } from "zod";
import { assetKinds, assetStatuses, meterKinds } from "./enums";
import { req, opt, day, isoDate, id } from "../../core/schemas";

export const assetDetailsInput = z.object({
  make: opt(80),
  model: opt(80),
  year: z.number().int().min(1900).max(2100).nullish().transform((v) => v ?? null),
  plate: opt(20),
  vin: opt(40),
  inspectionDue: isoDate,
  insuranceDue: isoDate,
  serviceDue: isoDate,
  address: opt(300),
  areaM2: z.number().min(0).max(1e7).nullish().transform((v) => v ?? null),
  /** Fields: hectares actually cropped. Empty means "what the parcels add up to". */
  usableAreaHa: z.number().min(0.01).max(100000).nullish().transform((v) => v ?? null),
});

export const assetInput = z.object({
  kind: z.enum(assetKinds),
  name: req(120),
  type: req(40),
  status: z.enum(assetStatuses).default("operational"),
  parentId: id.nullish().transform((v) => v || null),
  notes: opt(5000),
  details: assetDetailsInput.default(() => assetDetailsInput.parse({})),
});

export const meterReadingInput = z.object({
  kind: z.enum(meterKinds),
  value: z.number().min(0).max(1e8),
  recordedAt: day,
  note: opt(300),
});

export const assetContactInput = z.object({ contactId: id, role: opt(80) });

export type AssetInput = z.input<typeof assetInput>;

export type AssetDetails = z.output<typeof assetDetailsInput>;

export type MeterReadingInput = z.input<typeof meterReadingInput>;

export type AssetContactInput = z.input<typeof assetContactInput>;
