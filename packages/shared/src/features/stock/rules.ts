import { amountOf, mulDiv, pickPrice, sameUnitKind, scaled, unitSize, type CostBasis, type PriceCandidate } from "../economics";
import type { TreatmentKind } from "../fieldwork";
import { registerStatusAt, registerUseUntil, type ProductKind, type ProductUnit } from "../products";
import type { StockWarning } from "./enums";
import type { StockDetailDto, StockDto, StockEntryDto, StockLayerDto, StockMovementDto, StockPlannedDto } from "./types";

/**
 * Stock is counted exactly: every quantity becomes an integer number of millionths of its kind's smallest unit (ml, g,
 * seed unit) before anything is added, so 0.1 + 0.2 is 0.3 and a purchase in tonnes adds to uses in kilograms without drift.
 */
export const exactQuantity = (quantity: number, unit: ProductUnit) => scaled(quantity, unitSize(unit));

/** An exact quantity back in `unit`, to the millionth (half away from zero). */
export const fromExact = (exact: bigint, unit: ProductUnit) => Number(mulDiv(exact, 1n, BigInt(unitSize(unit)))) / 1e6;

/** `quantity` in `from` expressed in `to` (same kind of unit), exactly to the millionth: 1.2 t -> 1200 kg. */
export const convertQuantity = (quantity: number, from: ProductUnit, to: ProductUnit) => fromExact(exactQuantity(quantity, from), to);

export interface StockProductIn {
  id: string;
  name: string;
  kind: ProductKind;
  unit: ProductUnit;
  archived: boolean;
  minQuantity: number | null;
  /** The register entry it is linked to. */
  register: { authorisedUntil: string | null; saleUntil: string | null; useUntil: string | null; withdrawnOn: string | null } | null;
}

/** A purchase line of the product. */
export interface StockPurchaseIn {
  id: string;
  purchaseId: string;
  date: string;
  createdAt: string;
  counterparty: string | null;
  documentNo: string | null;
  quantity: number;
  unit: ProductUnit;
  netAmount: number;
  grossAmount: number;
}

/** A treatment's line of the product: its quantity is in the product's unit. */
export interface StockUseIn {
  treatmentId: string;
  groupId: string | null;
  kind: TreatmentKind;
  date: string;
  createdAt: string;
  fieldId: string;
  fieldName: string;
  fieldDeleted: boolean;
  quantity: number;
}

export interface StockInput {
  product: StockProductIn;
  purchases: readonly StockPurchaseIn[];
  /** Done treatments. */
  uses: readonly StockUseIn[];
  /** Planned treatments. */
  planned: readonly StockUseIn[];
  entries: readonly StockEntryDto[];
  /** How the farm counts money; null when the caller may not see it (no value, prices or sellers). */
  basis: CostBasis | null;
  /** Today, for the register's status. */
  today: string;
}

/** Order within one day: an opening stock is the start of its day and a count its end; purchases come in before work. */
const rank = { opening: 0, purchase: 1, use: 2, count: 3 } as const;

type Event = { rank: number; date: string; createdAt: string; id: string } & ({ type: "purchase"; p: StockPurchaseIn } | { type: "use"; u: StockUseIn } | { type: "entry"; e: StockEntryDto });

interface Layer {
  source: StockLayerDto["source"];
  id: string;
  date: string;
  quantity: bigint;
  /** `amount` grosze for `per` of exact quantity; null: no price. */
  price: { amount: bigint; per: bigint; date: string } | null;
}

/**
 * One product's stock and history:
 * - on hand = purchased − used in done treatments + corrections, in the product's unit (purchases in another unit of
 *   the same kind converted; a line in a unit that does not convert is shown but not counted);
 * - an opening stock (start of its day) or a count (end of its day) sets the stock to what was entered, and the
 *   difference from the records is its correction;
 * - planned treatments are not in stock: they are what will be needed (`planned`, `shortage`);
 * - the value is first in, first out: what is on hand is what came in last, each part at its own purchase's price; a
 *   surplus from an entry is priced by the economics price rule (`pickPrice`) on its day; without any purchase it has no price.
 */
export function stockDetail(input: StockInput): StockDetailDto {
  const { product, basis } = input;
  const unit = product.unit;
  const events: Event[] = [
    ...input.purchases.map((p): Event => ({ type: "purchase", p, rank: rank.purchase, date: p.date, createdAt: p.createdAt, id: p.id })),
    ...input.uses.map((u): Event => ({ type: "use", u, rank: rank.use, date: u.date, createdAt: u.createdAt, id: u.treatmentId })),
    ...input.entries.map((e): Event => ({ type: "entry", e, rank: rank[e.kind], date: e.date, createdAt: e.createdAt, id: e.id })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.rank - b.rank || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

  const candidates: PriceCandidate[] = input.purchases
    .filter((p) => sameUnitKind(p.unit, unit))
    .map((p) => ({ purchaseId: p.purchaseId, productId: product.id, date: p.date, createdAt: p.createdAt, counterparty: p.counterparty, quantity: p.quantity, unit: p.unit, netAmount: p.netAmount, grossAmount: p.grossAmount }));
  const priceOn = (date: string): Layer["price"] => {
    if (!basis) return null;
    const found = pickPrice(candidates, unit, date);
    return found ? { amount: BigInt(amountOf(basis, found)), per: exactQuantity(found.quantity, found.unit), date: found.date } : null;
  };

  let balance = 0n;
  let purchased = 0n;
  let used = 0n;
  let corrected = 0n;
  let unconverted = 0;
  let lastCount: string | null = null;
  const layers: Layer[] = [];
  const blank = { purchaseId: null, counterparty: null, documentNo: null, amount: null, treatmentId: null, groupId: null, treatmentKind: null, fieldId: null, fieldName: null, fieldDeleted: false, entry: null, skipped: false };
  const movements: StockMovementDto[] = events.map((ev) => {
    if (ev.type === "purchase") {
      const p = ev.p;
      const money = basis ? { counterparty: p.counterparty, documentNo: p.documentNo, amount: amountOf(basis, p) } : {};
      const base = { ...blank, ...money, kind: "purchase" as const, id: p.id, date: p.date, quantity: p.quantity, unit: p.unit, purchaseId: p.purchaseId };
      if (!sameUnitKind(p.unit, unit)) {
        unconverted++;
        return { ...base, change: 0, balance: fromExact(balance, unit), skipped: true };
      }
      const q = exactQuantity(p.quantity, p.unit);
      balance += q;
      purchased += q;
      layers.push({ source: "purchase", id: p.id, date: p.date, quantity: q, price: basis ? { amount: BigInt(amountOf(basis, p)), per: q, date: p.date } : null });
      return { ...base, change: fromExact(q, unit), balance: fromExact(balance, unit) };
    }
    if (ev.type === "use") {
      const u = ev.u;
      const q = exactQuantity(u.quantity, unit);
      balance -= q;
      used += q;
      return { ...blank, kind: "use" as const, id: u.treatmentId, date: u.date, quantity: u.quantity, unit, change: -fromExact(q, unit), balance: fromExact(balance, unit), treatmentId: u.treatmentId, groupId: u.groupId, treatmentKind: u.kind, fieldId: u.fieldId, fieldName: u.fieldName, fieldDeleted: u.fieldDeleted };
    }
    const e = ev.e;
    const target = sameUnitKind(e.unit, unit) ? exactQuantity(e.quantity, e.unit) : balance;
    const delta = target - balance;
    balance = target;
    corrected += delta;
    lastCount = e.date;
    if (delta > 0n) layers.push({ source: e.kind, id: e.id, date: e.date, quantity: delta, price: priceOn(e.date) });
    return { ...blank, kind: e.kind, id: e.id, date: e.date, quantity: e.quantity, unit: e.unit, change: fromExact(delta, unit), balance: fromExact(balance, unit), entry: e };
  });

  // First in, first out: what is on hand is the newest of what came in.
  let valueLayers: StockLayerDto[] | null = null;
  let value: StockDto["value"] = null;
  if (basis) {
    valueLayers = [];
    let left = balance > 0n ? balance : 0n;
    let amount = 0n;
    let unpriced = 0n;
    for (let i = layers.length - 1; i >= 0 && left > 0n; i--) {
      const layer = layers[i]!;
      const take = layer.quantity < left ? layer.quantity : left;
      left -= take;
      const part = layer.price ? mulDiv(layer.price.amount, take, layer.price.per) : null;
      if (part === null) unpriced += take;
      else amount += part;
      valueLayers.push({ source: layer.source, id: layer.id, date: layer.date, quantity: fromExact(take, unit), amount: part === null ? null : Number(part), priceDate: layer.price?.date ?? null });
    }
    value = { amount: Number(amount), unpriced: fromExact(unpriced, unit), basis };
  }

  const plannedUses: StockPlannedDto[] = [...input.planned]
    .sort((a, b) => a.date.localeCompare(b.date) || a.fieldName.localeCompare(b.fieldName, "pl"))
    .map((u) => ({ treatmentId: u.treatmentId, groupId: u.groupId, treatmentKind: u.kind, date: u.date, fieldId: u.fieldId, fieldName: u.fieldName, fieldDeleted: u.fieldDeleted, quantity: u.quantity }));
  const planned = input.planned.reduce((sum, u) => sum + exactQuantity(u.quantity, unit), 0n);
  const onHand = balance > 0n ? balance : 0n;
  const shortage = planned > onHand ? planned - onHand : 0n;
  const status = product.register ? registerStatusAt(product.register, input.today) : null;
  const min = product.minQuantity === null ? null : exactQuantity(product.minQuantity, unit);

  const warnings: StockWarning[] = [];
  if (balance < 0n) warnings.push("negative");
  if (balance > 0n && (status === "expired" || status === "withdrawn")) warnings.push("expired");
  if (shortage > 0n) warnings.push("shortage");
  if (min !== null && balance >= 0n && balance < min) warnings.push("low");
  if (balance > 0n && (status === "sale_off" || status === "use_up")) warnings.push("use_up");
  if (unconverted) warnings.push("unconverted");

  return {
    productId: product.id,
    name: product.name,
    kind: product.kind,
    unit,
    archived: product.archived,
    quantity: fromExact(balance, unit),
    purchased: fromExact(purchased, unit),
    used: fromExact(used, unit),
    corrected: fromExact(corrected, unit),
    planned: fromExact(planned, unit),
    afterPlanned: fromExact(balance - planned, unit),
    shortage: fromExact(shortage, unit),
    minQuantity: product.minQuantity,
    lastMovement: movements.at(-1)?.date ?? null,
    lastCount,
    registerStatus: status,
    useUntil: product.register ? registerUseUntil(product.register) : null,
    unconverted,
    warnings,
    value,
    movements,
    plannedUses,
    layers: valueLayers,
  };
}

/** The stock without its history, for the list. */
export function stockSummary(input: StockInput): StockDto {
  const { movements: _m, plannedUses: _p, layers: _l, ...summary } = stockDetail(input);
  return summary;
}

/** Whether the stock list shows a product: every live one, an archived one only with something on hand (or missing) or planned. */
export const stockListed = (s: StockDto) => (s.archived ? s.quantity !== 0 || s.planned !== 0 : true);
