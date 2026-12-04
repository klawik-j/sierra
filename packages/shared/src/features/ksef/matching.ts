import type { CostCategory } from "../economics";
import { foldText, type ProductUnit } from "../products";
import { lineUnitFits, packInText } from "./units";
import type { KsefLineAction, KsefSuggestionSource } from "./enums";

/*
 * Suggestions for an invoice line: what the farm decided for the same line before, else a product whose name is in the
 * line, else a cost category its words point at. The user always confirms; nothing is approved by itself.
 */

/** A line's text reduced to what identifies it: folded, punctuation and repeated spaces gone. */
export const lineKey = (description: string) =>
  foldText(description)
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .slice(0, 200);

/** What the farm decided for a line, remembered per seller and line text. */
export interface KsefMapping {
  /** The seller's NIP; "" when the invoice had none. */
  sellerNip: string;
  lineKey: string;
  action: KsefLineAction;
  productId: string | null;
  packSize: number | null;
  packUnit: ProductUnit | null;
  costCategory: CostCategory | null;
  /** ISO time; the newest wins among other sellers' mappings. */
  updatedAt: string;
}

export interface KsefSuggestion {
  source: KsefSuggestionSource;
  action: KsefLineAction;
  productId: string | null;
  packSize: number | null;
  packUnit: ProductUnit | null;
  costCategory: CostCategory | null;
  /** `register`: the register entry whose name is in the line (the product has to be added to the farm first). */
  registerId: string | null;
}

const COST_WORDS: [CostCategory, RegExp][] = [
  ["fuel", /\b(olej napedowy|on ?(arktyczny|grzewczy)?|diesel|benzyna|pb ?9[58]|lpg|paliwo|ad ?blue)\b/],
  ["repairs", /\b(naprawa|naprawy|serwis|przeglad|czesc|czesci|filtr|filtry|opona|opony|lozysko|pasek|akumulator|olej silnikowy|olej hydrauliczny|smar)\b/],
  ["drying", /\b(suszenie|dosuszanie|czyszczenie ziarna|magazynowanie|przechowywanie)\b/],
  ["services", /\b(usluga|uslugi|uslugowy|uslugowe|transport|przewoz|koszenie|zbior|omlot|siew uslugowy|doradztwo|analiza gleby|badanie gleby)\b/],
  ["rent", /\b(dzierzawa|czynsz)\b/],
  ["insurance", /\b(ubezpieczenie|polisa|skladka)\b/],
  ["tax", /\b(podatek|oplata skarbowa)\b/],
];

/** A cost category the line's words point at ("Olej napędowy" -> fuel, "Naprawa siewnika" -> repairs); null when none. */
export function costCategoryOf(description: string): CostCategory | null {
  const text = ` ${lineKey(description)} `;
  return COST_WORDS.find(([, re]) => re.test(text))?.[0] ?? null;
}

export interface MatchableProduct {
  id: string;
  name: string;
  unit: ProductUnit;
}

/** The farm product whose name the line contains, the longest name winning ("Roundup 360 Plus" over "Roundup"). */
export function productInLine(description: string, products: readonly MatchableProduct[]): MatchableProduct | null {
  const text = ` ${lineKey(description)} `;
  let best: MatchableProduct | null = null;
  for (const p of products) {
    const name = lineKey(p.name);
    if (name.length >= 3 && text.includes(` ${name} `) && (!best || name.length > lineKey(best.name).length)) best = p;
  }
  return best;
}

/** The pack size to offer for a line of a product: none when the line's unit converts, else the remembered one or the one in its text. */
export function packFor(line: { description: string; unit: string | null }, productUnit: ProductUnit, remembered?: { packSize: number | null; packUnit: ProductUnit | null } | null): { packSize: number | null; packUnit: ProductUnit | null } {
  if (lineUnitFits(line.unit, productUnit)) return { packSize: null, packUnit: null };
  if (remembered?.packSize && remembered.packUnit && lineUnitFits(remembered.packUnit, productUnit)) return { packSize: remembered.packSize, packUnit: remembered.packUnit };
  const inText = packInText(line.description);
  if (inText && lineUnitFits(inText.unit, productUnit)) return { packSize: inText.size, packUnit: inText.unit };
  return { packSize: null, packUnit: null };
}

/**
 * The suggestion for one line. `products` are the farm's live products; a remembered product that was archived since
 * is not suggested. `register` is the register entry whose name is in the line, when the API found one.
 */
export function suggestLine(
  line: { description: string; unit: string | null },
  sellerNip: string | null,
  mappings: readonly KsefMapping[],
  products: readonly MatchableProduct[],
  register: { id: string } | null = null,
): KsefSuggestion | null {
  const key = lineKey(line.description);
  const live = (m: KsefMapping) => m.action !== "product" || products.some((p) => p.id === m.productId);
  const own = key ? mappings.find((m) => m.lineKey === key && m.sellerNip === (sellerNip ?? "") && live(m)) : undefined;
  const other = key && !own ? [...mappings].filter((m) => m.lineKey === key && live(m)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] : undefined;
  const remembered = own ?? other;
  if (remembered) {
    const product = products.find((p) => p.id === remembered.productId);
    return {
      source: own ? "remembered" : "remembered_text",
      action: remembered.action,
      productId: product?.id ?? null,
      ...(product ? packFor(line, product.unit, remembered) : { packSize: null, packUnit: null }),
      costCategory: remembered.action === "cost" ? remembered.costCategory : null,
      registerId: null,
    };
  }
  const product = productInLine(line.description, products);
  if (product) return { source: "product_name", action: "product", productId: product.id, ...packFor(line, product.unit), costCategory: null, registerId: null };
  if (register) return { source: "register", action: "product", productId: null, packSize: null, packUnit: null, costCategory: null, registerId: register.id };
  const category = costCategoryOf(line.description);
  if (category) return { source: "keywords", action: "cost", productId: null, packSize: null, packUnit: null, costCategory: category, registerId: null };
  return null;
}
