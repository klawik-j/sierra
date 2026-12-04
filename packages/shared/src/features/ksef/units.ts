import { foldText, type ProductUnit } from "../products";
import { sameUnitKind, unitKind } from "../economics";

/*
 * Units as sellers write them on invoices (P_8A is free text) and how a line's quantity becomes a quantity of a product.
 * A line in a unit of the product's kind (t for a product in kg) converts as it is; a line in packs ("szt." of a 5 l
 * canister) needs the pack size: 4 szt. × 5 l = 20 l.
 */

/** A unit a product can be counted in, with how many of it one invoice unit is (1 m³ = 1000 l, 1 dt = 100 kg). */
export interface InvoiceUnit {
  unit: ProductUnit;
  factor: number;
}

const UNITS: Record<string, InvoiceUnit> = {
  t: { unit: "t", factor: 1 },
  ton: { unit: "t", factor: 1 },
  tona: { unit: "t", factor: 1 },
  tony: { unit: "t", factor: 1 },
  tone: { unit: "t", factor: 1 },
  mg: { unit: "t", factor: 1 },
  dt: { unit: "kg", factor: 100 },
  q: { unit: "kg", factor: 100 },
  kwintal: { unit: "kg", factor: 100 },
  kg: { unit: "kg", factor: 1 },
  kilogram: { unit: "kg", factor: 1 },
  kilogramy: { unit: "kg", factor: 1 },
  g: { unit: "g", factor: 1 },
  gr: { unit: "g", factor: 1 },
  gram: { unit: "g", factor: 1 },
  l: { unit: "l", factor: 1 },
  ltr: { unit: "l", factor: 1 },
  litr: { unit: "l", factor: 1 },
  litry: { unit: "l", factor: 1 },
  litrow: { unit: "l", factor: 1 },
  dm3: { unit: "l", factor: 1 },
  m3: { unit: "l", factor: 1000 },
  ml: { unit: "ml", factor: 1 },
  js: { unit: "su", factor: 1 },
  jedn: { unit: "su", factor: 1 },
  "jedn siewna": { unit: "su", factor: 1 },
  "jednostka siewna": { unit: "su", factor: 1 },
  su: { unit: "su", factor: 1 },
};

/** "szt.", "Kg", "litr", "m3", "j.s." -> a product unit and factor; null for pieces, packs, services and anything unknown. */
export function invoiceUnit(text: string | null | undefined): InvoiceUnit | null {
  const key = foldText(text ?? "")
    .replace(/[³]/g, "3")
    .replace(/\./g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return UNITS[key] ?? UNITS[key.replace(/ /g, "")] ?? null;
}

/**
 * A pack size written in a line's text: "Roundup 360 Plus 5L" -> 5 l, "Saletra 25 kg worek" -> 25 kg, "(op. 500 ml)" ->
 * 500 ml, "1x20L" -> 20 l. The last size in the text wins ("Mospilan 20 SP 0,5 kg" is 0.5 kg, not 20). Null when none.
 */
export function packInText(text: string | null | undefined): { size: number; unit: ProductUnit } | null {
  const found = [...foldText(text ?? "").matchAll(/(?:^|x|[^a-z0-9,.])(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml|t|js)(?![a-z0-9])/g)];
  const last = found[found.length - 1];
  if (!last) return null;
  const size = Number(last[1]!.replace(",", "."));
  const unit = invoiceUnit(last[2]);
  return size > 0 && unit ? { size: size * unit.factor, unit: unit.unit } : null;
}

/** Whether a line's own unit converts to the product's: then no pack size is needed. */
export const lineUnitFits = (lineUnit: string | null | undefined, productUnit: ProductUnit) => {
  const u = invoiceUnit(lineUnit);
  return !!u && sameUnitKind(u.unit, productUnit);
};

/**
 * What a line adds to the product: its quantity in a unit of the product's kind. A line whose unit fits keeps it (2.5 t
 * stays 2.5 t, 3 m³ becomes 3000 l); otherwise the quantity counts packs of `pack` (4 × 5 l = 20 l). Null when the line
 * has no quantity, the pack size is missing or of another kind, or the result is not positive.
 */
export function purchaseQuantity(line: { quantity: number | null; unit: string | null }, productUnit: ProductUnit, pack: { size: number; unit: ProductUnit } | null): { quantity: number; unit: ProductUnit } | null {
  if (line.quantity === null || !(line.quantity > 0)) return null;
  const own = invoiceUnit(line.unit);
  if (own && sameUnitKind(own.unit, productUnit)) return { quantity: round6(line.quantity * own.factor), unit: own.unit };
  if (!pack || !(pack.size > 0) || unitKind(pack.unit) !== unitKind(productUnit)) return null;
  return { quantity: round6(line.quantity * pack.size), unit: pack.unit };
}

/** Quantities carry at most six decimals, as everywhere in Sierra. */
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
