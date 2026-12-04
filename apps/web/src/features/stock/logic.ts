import { exactQuantity, fromExact, type ProductKind, type ProductUnit, type StockDto, type StockEntryKind, type StockMovementDto, type StockWarning } from "@sierra/shared";
import type { TFn } from "../../core/i18n";

/** A quantity for people, with its unit: "120 l", "1 250,5 kg", "0,125 l". Up to three decimals; the rest is noise in a store room. */
export function quantityText(t: TFn, locale: string, quantity: number, unit: ProductUnit) {
  // A real minus sign: a hyphen reads as a dash next to a big number.
  return `${new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-GB", { maximumFractionDigits: 3 }).format(quantity).replace("-", "\u2212")} ${t(`unit.${unit}`)}`;
}

/** The one state a product's stock shows first: its most urgent warning, else nothing left or in stock. */
export type StockState = StockWarning | "empty" | "ok";

export const stockState = (s: Pick<StockDto, "warnings" | "quantity">): StockState => s.warnings[0] ?? (s.quantity === 0 ? "empty" : "ok");

const tones = { negative: "danger", expired: "danger", shortage: "warn", low: "warn", use_up: "warn", unconverted: "info", empty: "muted", ok: "primary" } as const satisfies Record<StockState, string>;

/** Badge colour: red for what may not go on (stock missing, past the use-up date), amber for what to plan for, grey for nothing left. */
export const toneOf = (state: StockState) => tones[state];

/** One-tap fixes of a warning. */
export type StockFix = "purchase" | "count" | "opening" | "product" | "purchases";

/** The fixes of a warning that the user may make: purchases for `economics.manage`, counts for `fieldwork.manage`. */
export function warningFixes(warning: StockWarning, can: { purchases: boolean; stock: boolean }, onProductPage = false): StockFix[] {
  const all: Record<StockWarning, StockFix[]> = {
    negative: ["purchase", "opening", "count"],
    shortage: ["purchase"],
    low: ["purchase"],
    expired: onProductPage ? ["count"] : ["product", "count"],
    use_up: onProductPage ? [] : ["product"],
    unconverted: ["purchases"],
  };
  return all[warning].filter((f) => (f === "purchase" || f === "purchases" ? can.purchases : f === "count" || f === "opening" ? can.stock : true));
}

export type StockSortKey = "name" | "kind" | "quantity" | "planned" | "afterPlanned" | "value" | "lastMovement";

/** The list sorted by a column; ties go by name, and rows without the value (no price, never moved) last. */
export function sortStock(rows: readonly StockDto[], key: StockSortKey, dir: "asc" | "desc"): StockDto[] {
  const byName = (a: StockDto, b: StockDto) => a.name.localeCompare(b.name, "pl");
  const valueOf = (s: StockDto): string | number | null => (key === "value" ? (s.value?.amount ?? null) : key === "name" ? s.name : s[key]);
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === "name") return sign * byName(a, b);
    const x = valueOf(a);
    const y = valueOf(b);
    if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return c ? sign * c : byName(a, b);
  });
}

/** Products of a kind (or all), optionally only those that need attention. */
export const filterStock = (rows: readonly StockDto[], kind: ProductKind | "all", attention = false) => rows.filter((s) => (kind === "all" || s.kind === kind) && (!attention || s.warnings.length > 0));

/**
 * What the records say is on hand, in the product's unit, where a new entry of `kind` on `date` would go: an opening
 * stock is the start of its day, a count its end. `exceptId` leaves out the entry being edited. Counted exactly.
 */
export function expectedOn(movements: readonly StockMovementDto[], unit: ProductUnit, date: string, kind: StockEntryKind, exceptId?: string): number {
  let balance = 0n;
  for (const m of movements) {
    if (m.id === exceptId) continue;
    if (kind === "opening" ? m.date >= date : m.date > date) break;
    balance = m.entry ? exactQuantity(m.entry.quantity, m.entry.unit) : balance + exactQuantity(Math.abs(m.change), unit) * (m.change < 0 ? -1n : 1n);
  }
  return fromExact(balance, unit);
}

/** The stock list as a spreadsheet; values only when the caller sees them. Polish: ";" and a decimal comma. */
export function stockCsv(rows: readonly StockDto[], t: TFn, locale: string) {
  const sep = locale === "pl" ? ";" : ",";
  const num = (n: number | null) => (n === null ? "" : locale === "pl" ? String(n).replace(".", ",") : String(n));
  const text = (s: string) => `"${s.replaceAll('"', '""')}"`;
  const money = rows.some((r) => r.value);
  const header = [
    t("stock.col.product"),
    t("stock.col.kind"),
    t("stock.col.unit"),
    t("stock.col.quantity"),
    t("stock.purchased"),
    t("stock.used"),
    t("stock.corrected"),
    t("stock.col.planned"),
    t("stock.col.afterPlanned"),
    t("stock.col.minimum"),
    ...(money ? [t("stock.col.valueZl"), t("stock.col.unpriced")] : []),
    t("stock.col.lastMovement"),
    t("stock.col.warnings"),
  ];
  const lines = rows.map((s) => [
    text(s.archived ? t("stock.archivedName", { name: s.name }) : s.name),
    text(t(`productKind.${s.kind}`)),
    text(t(`unit.${s.unit}`)),
    num(s.quantity),
    num(s.purchased),
    num(s.used),
    num(s.corrected),
    num(s.planned),
    num(s.afterPlanned),
    num(s.minQuantity),
    ...(money ? [num(s.value ? s.value.amount / 100 : null), num(s.value?.unpriced ?? null)] : []),
    s.lastMovement ?? "",
    text(s.warnings.map((w) => t(`stockWarning.${w}`)).join(", ")),
  ]);
  return `\ufeff${[header.map(text), ...lines].map((r) => r.join(sep)).join("\r\n")}\r\n`;
}

/** What a warning says about a product, with its numbers. `day` formats a date. */
export function warningText(t: TFn, locale: string, s: StockDto, warning: StockWarning, day: (d: string) => string) {
  const q = (n: number) => quantityText(t, locale, n, s.unit);
  switch (warning) {
    case "negative":
      return t("stock.warn.negative", { q: q(-s.quantity) });
    case "expired":
      return t(s.registerStatus === "withdrawn" ? "stock.warn.withdrawn" : "stock.warn.expired", { q: q(s.quantity) });
    case "shortage":
      return t("stock.warn.shortage", { q: q(s.shortage), need: q(s.planned), have: q(Math.max(s.quantity, 0)) });
    case "low":
      return t("stock.warn.low", { q: q(s.quantity), min: q(s.minQuantity ?? 0) });
    case "use_up":
      return s.useUntil ? t("stock.warn.use_up", { q: q(s.quantity), date: day(s.useUntil) }) : t("stock.warn.use_upNoDate");
    case "unconverted":
      return t("stock.warn.unconverted", { n: s.unconverted });
  }
}

/** The short label of a product's state for a badge. */
export function stateLabel(t: TFn, s: StockDto, state: StockState, day: (d: string) => string) {
  if (state === "use_up") return s.useUntil ? t("stock.badge.use_up", { date: day(s.useUntil) }) : t("stock.badge.use_upNoDate");
  return t(`stock.badge.${state}`);
}
