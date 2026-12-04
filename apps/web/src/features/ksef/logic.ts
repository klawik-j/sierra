import { purchaseQuantity, tokenExpiry, tokenNip, type CostCategory, type KsefInvoiceDto, type KsefLineAction, type KsefLineDecision, type KsefLineDto, type KsefStatusDto, type ProductUnit } from "@sierra/shared";

/*
 * What the KSeF screens work out without the server: the decision each line starts with, whether the invoice can be
 * approved, what a line adds to a product, and how the connection is doing. Unit-tested in apps/web/test/ksef.test.ts.
 */

/** A line's decision as the screen holds it: the pack size as typed. */
export interface LineChoice {
  action: KsefLineAction | null;
  productId: string | null;
  packSize: string;
  packUnit: ProductUnit | null;
  category: CostCategory | null;
}

export type Choices = Record<string, LineChoice>;

const empty: LineChoice = { action: null, productId: null, packSize: "", packUnit: null, category: null };

/** The lines that need a decision: every line of an invoice; of a correction, only the items its original does not have. */
export function decidableLines(inv: Pick<KsefInvoiceDto, "lines" | "correction">): KsefLineDto[] {
  if (inv.correction) return inv.lines.filter((l) => inv.correction!.unmatched.some((u) => u.lineId === l.id));
  return inv.lines.filter((l) => !l.before);
}

/** The amounts a correction's new item adds (the group's change), else the line's own. */
export function lineAmounts(inv: Pick<KsefInvoiceDto, "correction">, line: KsefLineDto) {
  const group = inv.correction?.unmatched.find((u) => u.lineId === line.id);
  return group ? { quantity: group.quantity, netAmount: group.netAmount, grossAmount: group.grossAmount } : { quantity: line.quantity, netAmount: line.netAmount, grossAmount: line.grossAmount };
}

const decimal = (n: number | null, locale: string) => (n === null ? "" : new Intl.NumberFormat(locale, { maximumFractionDigits: 6, useGrouping: false }).format(n));

/** Each line starts with Sierra's suggestion (a register product only says which one to add: the product is still to pick). */
export function initialChoices(inv: KsefInvoiceDto, locale = "pl"): Choices {
  const out: Choices = {};
  for (const line of decidableLines(inv)) {
    const s = line.suggestion;
    out[line.id] = s ? { action: s.action, productId: s.productId, packSize: decimal(s.packSize, locale), packUnit: s.packUnit, category: s.costCategory } : { ...empty };
  }
  return out;
}

/** A typed number: "2,5" and "2.5"; null when it is not a positive number. */
export function positive(text: string) {
  const n = Number(text.trim().replace(/\s/g, "").replace(",", "."));
  return text.trim() && Number.isFinite(n) && n > 0 ? n : null;
}

export type ChoiceProblem = "undecided" | "product" | "pack" | "category" | "negative";

/** Why a line's decision cannot be sent yet; null when it can. `productUnit` is the chosen product's unit. */
export function choiceProblem(line: Pick<KsefLineDto, "unit">, amounts: { quantity: number | null; netAmount: number; grossAmount: number }, choice: LineChoice | undefined, productUnit: ProductUnit | null): ChoiceProblem | null {
  if (!choice?.action) return "undecided";
  if (choice.action === "ignore") return null;
  if (amounts.netAmount < 0 || amounts.grossAmount < 0) return "negative";
  if (choice.action === "cost") return choice.category ? null : "category";
  if (!choice.productId || !productUnit) return "product";
  return addedQuantity(line, amounts.quantity, choice, productUnit) ? null : "pack";
}

/** What a product line adds to the product: 2.5 t, or 4 szt. × 5 l = 20 l. Null when it cannot be counted yet. */
export function addedQuantity(line: Pick<KsefLineDto, "unit">, quantity: number | null, choice: LineChoice, productUnit: ProductUnit) {
  const size = positive(choice.packSize);
  return purchaseQuantity({ quantity, unit: line.unit }, productUnit, size ? { size, unit: choice.packUnit ?? productUnit } : null);
}

/** The decisions to send, for lines whose choice has no problem left; a pack size without a unit is in the product's. */
export function toDecisions(lines: KsefLineDto[], choices: Choices, unitOf: (productId: string) => ProductUnit | null): KsefLineDecision[] {
  return lines.map((line) => {
    const c = choices[line.id]!;
    const size = positive(c.packSize);
    if (c.action === "product") return { lineId: line.id, action: "product", productId: c.productId!, packSize: size, packUnit: size ? (c.packUnit ?? unitOf(c.productId!)) : null };
    if (c.action === "cost") return { lineId: line.id, action: "cost", category: c.category! };
    return { lineId: line.id, action: "ignore" };
  });
}

/** How the connection is doing, as a tone and a text key of `ksef.state.*`. */
export function connectionState(s: Pick<KsefStatusDto, "connected" | "state" | "syncing" | "tokenValidTo">, now = new Date()): { tone: "primary" | "warn" | "danger" | "info" | "muted"; key: "off" | "syncing" | "reconnect" | "error" | "expiring" | "ok" } {
  if (!s.connected) return { tone: "muted", key: "off" };
  if (s.syncing) return { tone: "info", key: "syncing" };
  if (s.state === "reconnect") return { tone: "danger", key: "reconnect" };
  if (s.state === "error") return { tone: "warn", key: "error" };
  if (expiresWithin(s.tokenValidTo, 30, now)) return { tone: "warn", key: "expiring" };
  return { tone: "primary", key: "ok" };
}

/** Whether a token runs out within `days` days. */
export function expiresWithin(validTo: string | null, days: number, now = new Date()) {
  return !!validTo && new Date(validTo).getTime() - now.getTime() < days * 864e5;
}

/** What a pasted token tells before anything is sent: its NIP and last day. */
export const tokenHints = (token: string) => {
  const clean = token.replace(/\s+/g, "");
  return { nip: tokenNip(clean), expiry: tokenExpiry(clean) };
};

/** The first day offered for a new connection: 1 January of this year (KSeF has every purchase invoice since February 2026). */
export const defaultFrom = (today: string) => `${today.slice(0, 4)}-01-01`;
