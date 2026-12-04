import { z } from "zod";
import { day, opt } from "../../core/schemas";
import { productUnits } from "../products";
import { stockEntryKinds } from "./enums";

/** An opening stock or a count of one product: the quantity there was, in any unit of the product's kind (t for a product in kg). */
export const stockEntryInput = z.object({
  kind: z.enum(stockEntryKinds),
  date: day,
  quantity: z.number().min(0).max(1e9),
  unit: z.enum(productUnits),
  note: opt(500),
});

/** The quantity below which a product is low; null: no minimum. In the product's unit. */
export const stockMinimumInput = z.object({
  minQuantity: z.number().min(0).max(1e9).nullish().transform((v) => v ?? null),
});

export type StockEntryInput = z.input<typeof stockEntryInput>;

export type StockMinimumInput = z.input<typeof stockMinimumInput>;
