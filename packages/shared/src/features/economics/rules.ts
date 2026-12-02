import type { CropCode, CropRole, TreatmentDto, YieldOutput } from "../fieldwork";
import type { ProductKind, ProductUnit } from "../products";
import type { CostBasis, ReportCostKey } from "./enums";
import { allocate, sameUnitKind, scaled, share, unitKind, unitSize } from "./money";
import type { BreakdownDto, EconomicsReportDto, GapDto, PriceSourceDto, ReportInput, ReportRowDto, RowHarvestDto, RowItemDto, SalePoolDto, TreatmentCostDto } from "./types";

/** The amount that counts for the farm: net for an active VAT payer, gross for a flat-rate farmer. */
export const amountOf = (basis: CostBasis, x: { netAmount: number; grossAmount: number }) => (basis === "net" ? x.netAmount : x.grossAmount);

/** The report's cost group of a product kind. */
export const productCostKey = (kind: ProductKind): ReportCostKey => (kind === "other" ? "other_products" : kind);

/** Crops of one kind across fields: by code, and by the farm's own name for `other`. */
export const cropKey = (crop: CropCode, name: string | null) => (crop === "other" ? `other:${(name ?? "").trim().toLowerCase()}` : crop);

/** A purchase line a price can be taken from. */
export interface PriceCandidate {
  purchaseId: string;
  productId: string;
  date: string;
  /** Orders purchases of one day. */
  createdAt: string;
  counterparty: string | null;
  quantity: number;
  unit: ProductUnit;
  netAmount: number;
  grossAmount: number;
}

/**
 * The price rule: a product used on a day costs what its latest purchase on or before that day cost. When it was only bought
 * later (the invoice came after the work), the first purchase after the day is used and marked `later`.
 * Purchases in a unit that does not convert to the product's are skipped.
 */
export function pickPrice(candidates: readonly PriceCandidate[], productUnit: ProductUnit, date: string): (PriceCandidate & { later: boolean }) | null {
  const usable = candidates.filter((c) => sameUnitKind(c.unit, productUnit)).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  let before: PriceCandidate | null = null;
  for (const c of usable) {
    if (c.date > date) return before ? { ...before, later: false } : { ...c, later: true };
    before = c;
  }
  return before ? { ...before, later: false } : null;
}

/** Cost of `quantity` (in the product's unit) at a purchase's price: quantity × amount ÷ quantity bought, units converted, rounded to the grosz. */
export const lineCost = (quantity: number, productUnit: ProductUnit, purchase: { quantity: number; unit: ProductUnit }, amount: number) =>
  share(amount, scaled(quantity, unitSize(productUnit)), scaled(purchase.quantity, unitSize(purchase.unit)));

type TreatmentIn = Pick<TreatmentDto, "id" | "fieldId" | "fieldName" | "cropId" | "season" | "kind" | "date" | "areaHa" | "products">;

/** Prices every product line of the treatments by the price rule. */
export function priceTreatments(treatments: readonly TreatmentIn[], purchases: readonly PriceCandidate[], basis: CostBasis): TreatmentCostDto[] {
  const byProduct = new Map<string, PriceCandidate[]>();
  for (const p of purchases) byProduct.set(p.productId, [...(byProduct.get(p.productId) ?? []), p]);
  return treatments.map((t) => {
    const lines = t.products.map((l) => {
      const found = pickPrice(byProduct.get(l.productId) ?? [], l.unit, t.date);
      const amount = found ? amountOf(basis, found) : 0;
      const price: PriceSourceDto | null = found ? { purchaseId: found.purchaseId, date: found.date, counterparty: found.counterparty, quantity: found.quantity, unit: found.unit, amount, later: found.later } : null;
      return { productId: l.productId, productName: l.productName, productKind: l.productKind, quantity: l.quantity, unit: l.unit, cost: found ? lineCost(l.quantity, l.unit, found, amount) : null, price };
    });
    return {
      treatmentId: t.id,
      fieldId: t.fieldId,
      fieldName: t.fieldName,
      cropId: t.cropId,
      season: t.season,
      kind: t.kind,
      date: t.date,
      areaHa: t.areaHa,
      lines,
      total: lines.reduce((sum, l) => sum + (l.cost ?? 0), 0),
      unpriced: lines.filter((l) => l.cost === null).length,
    };
  });
}

interface Acc {
  sales: number;
  valuation: number;
  estimate: number;
  subsidies: number;
  otherRevenue: number;
  direct: Partial<Record<ReportCostKey, number>>;
  overhead: Partial<Record<ReportCostKey, number>>;
  unpriced: number;
  treatmentIds: string[];
  items: Map<string, RowItemDto>;
  harvest: Map<string, RowHarvestDto>;
}

const newAcc = (): Acc => ({ sales: 0, valuation: 0, estimate: 0, subsidies: 0, otherRevenue: 0, direct: {}, overhead: {}, unpriced: 0, treatmentIds: [], items: new Map(), harvest: new Map() });

const addTo = (rec: Partial<Record<ReportCostKey, number>>, key: ReportCostKey, amount: number) => {
  rec[key] = (rec[key] ?? 0) + amount;
};

function addItem(acc: Acc, item: RowItemDto) {
  const k = `${item.ref}:${item.id}`;
  const had = acc.items.get(k);
  acc.items.set(k, had ? { ...had, amount: had.amount + item.amount } : { ...item });
}

function addHarvest(acc: Acc, h: RowHarvestDto) {
  const had = acc.harvest.get(h.pool);
  acc.harvest.set(h.pool, had ? { pool: h.pool, quantity: had.quantity + h.quantity, sales: had.sales + h.sales, valuation: had.valuation + h.valuation, estimate: had.estimate + h.estimate } : { ...h });
}

function merge(into: Acc, from: Acc) {
  into.sales += from.sales;
  into.valuation += from.valuation;
  into.estimate += from.estimate;
  into.subsidies += from.subsidies;
  into.otherRevenue += from.otherRevenue;
  for (const [k, v] of Object.entries(from.direct)) addTo(into.direct, k as ReportCostKey, v);
  for (const [k, v] of Object.entries(from.overhead)) addTo(into.overhead, k as ReportCostKey, v);
  into.unpriced += from.unpriced;
  into.treatmentIds.push(...from.treatmentIds);
  for (const item of from.items.values()) addItem(into, item);
  for (const h of from.harvest.values()) addHarvest(into, h);
}

const sum = (rec: Partial<Record<ReportCostKey, number>>) => Object.values(rec).reduce((a, b) => a + (b ?? 0), 0);

function breakdown(acc: Acc): BreakdownDto {
  const revenue = acc.sales + acc.valuation + acc.estimate + acc.subsidies + acc.otherRevenue;
  const directTotal = sum(acc.direct);
  const overheadTotal = sum(acc.overhead);
  return {
    sales: acc.sales,
    valuation: acc.valuation,
    estimate: acc.estimate,
    subsidies: acc.subsidies,
    otherRevenue: acc.otherRevenue,
    revenue,
    direct: acc.direct,
    directTotal,
    margin: revenue - directTotal,
    overhead: acc.overhead,
    overheadTotal,
    result: revenue - directTotal - overheadTotal,
    unpriced: acc.unpriced,
  };
}

interface Unit {
  fieldId: string;
  cropId: string | null;
  key: string | null;
  role: CropRole | null;
  areaHa: number | null;
  acc: Acc;
}

/** Tonnes or pieces, the unit a crop's harvest is pooled and priced in. */
const poolUnit = (unit: string): "t" | "pcs" => (unitKind(unit) === "mass" ? "t" : "pcs");
/** A quantity in a yield unit as tonnes (or pieces). */
const inPoolUnit = (quantity: number, unit: string) => (poolUnit(unit) === "t" ? (quantity * unitSize(unit)) / 1e6 : quantity);

/**
 * The season's economics per field and per crop. How each figure is made:
 * - Product costs: each treatment line priced by `pickPrice`, rounded to the grosz per line. A line without a price adds
 *   nothing and is counted in `unpriced` and listed as a gap, so an incomplete cost never passes for a complete one.
 * - Costs and revenues of a field (and crop) count there whole. Those of a crop across fields are spread over that crop's
 *   hectares; those of the whole farm over the season's cropped hectares (main crops, and fields with records but no main
 *   crop). Farm-wide costs are kept apart as `overhead`, so the margin before them can be compared too.
 * - Harvest: each crop's sales and valuations are pooled for the season and shared out by each field's recorded yield.
 *   Harvest neither sold nor valued is valued at the pool's average price as `estimate`; with no sale at all it is a gap.
 * - A deleted field counts like a live one, with the area it is given (the one it had when deleted), but only in a
 *   season where it has records: a crop planned on it alone is left out.
 * Every spread is exact: the parts add up to the whole to the grosz.
 */
export function economicsReport(input: ReportInput, basisChosen = true): EconomicsReportDto {
  const amount = (x: { netAmount: number; grossAmount: number }) => amountOf(input.costBasis, x);
  const fieldById = new Map(input.fields.map((f) => [f.id, f]));
  // A deleted field takes part in a season only through its records there; a crop planned on it alone is left out.
  const recorded = new Set([...input.treatments, ...input.yields, ...input.costs, ...input.revenues].flatMap((x) => (x.fieldId ? [x.fieldId] : [])));
  const seasonCrops = input.crops.filter((c) => !fieldById.get(c.fieldId)?.deleted || recorded.has(c.fieldId));
  const cropById = new Map(seasonCrops.map((c) => [c.id, c]));
  const units = new Map<string, Unit>();
  const unassigned = newAcc();
  const gaps: GapDto[] = [];
  const noCrop = new Map<string, { treatments: number; yields: number; entries: number }>();
  const flagNoCrop = (fieldId: string, what: "treatments" | "yields" | "entries") => {
    const had = noCrop.get(fieldId) ?? { treatments: 0, yields: 0, entries: 0 };
    had[what] += 1;
    noCrop.set(fieldId, had);
  };

  for (const c of seasonCrops) units.set(`${c.fieldId}|${c.id}`, { fieldId: c.fieldId, cropId: c.id, key: cropKey(c.crop, c.name), role: c.role, areaHa: c.areaHa ?? fieldById.get(c.fieldId)?.areaHa ?? null, acc: newAcc() });
  const unitOf = (fieldId: string, cropId: string | null) => {
    const id = cropId && cropById.has(cropId) ? cropId : null;
    const k = `${fieldId}|${id ?? ""}`;
    let u = units.get(k);
    if (!u) {
      u = { fieldId, cropId: null, key: null, role: null, areaHa: fieldById.get(fieldId)?.areaHa ?? null, acc: newAcc() };
      units.set(k, u);
    }
    return u;
  };

  // Product costs.
  const noPrice = new Map<string, Extract<GapDto, { kind: "no_price" }>>();
  for (const t of input.treatments) {
    const u = unitOf(t.fieldId, t.cropId);
    if (!u.cropId) flagNoCrop(t.fieldId, "treatments");
    u.acc.treatmentIds.push(t.treatmentId);
    for (const l of t.lines) {
      if (l.cost === null) {
        u.acc.unpriced += 1;
        const g = noPrice.get(l.productId) ?? { kind: "no_price" as const, productId: l.productId, productName: l.productName, unit: l.unit, quantity: 0, lines: 0 };
        g.quantity = Math.round((g.quantity + l.quantity) * 1e6) / 1e6;
        g.lines += 1;
        noPrice.set(l.productId, g);
      } else addTo(u.acc.direct, productCostKey(l.productKind), l.cost);
    }
  }
  gaps.push(...noPrice.values());

  // Entries on one field go there whole; the rest wait until every unit exists.
  type Spread = { ref: "cost" | "revenue"; id: string; amount: number; crop: CropCode | null; cropName: string | null; put: (acc: Acc, part: number, spread: boolean) => void };
  const spreads: Spread[] = [];
  for (const c of input.costs) {
    const put = (acc: Acc, part: number, spread: boolean) => {
      addTo(c.fieldId || c.crop ? acc.direct : acc.overhead, c.category, part);
      addItem(acc, { ref: "cost", id: c.id, amount: part, spread });
    };
    if (c.fieldId) {
      const u = unitOf(c.fieldId, c.cropId);
      if (!u.cropId) flagNoCrop(c.fieldId, "entries");
      put(u.acc, amount(c), false);
    } else spreads.push({ ref: "cost", id: c.id, amount: amount(c), crop: c.crop, cropName: c.cropName, put });
  }
  const harvestKinds = new Set(["sale", "valuation"]);
  for (const r of input.revenues) {
    if (harvestKinds.has(r.kind)) continue;
    const put = (acc: Acc, part: number, spread: boolean) => {
      if (r.kind === "subsidy") acc.subsidies += part;
      else acc.otherRevenue += part;
      addItem(acc, { ref: "revenue", id: r.id, amount: part, spread });
    };
    if (r.fieldId) {
      const u = unitOf(r.fieldId, r.cropId);
      if (!u.cropId) flagNoCrop(r.fieldId, "entries");
      put(u.acc, amount(r), false);
    } else spreads.push({ ref: "revenue", id: r.id, amount: amount(r), crop: r.crop, cropName: r.cropName, put });
  }

  // Harvest pools: a crop and output, in tonnes or pieces.
  const pools = new Map<string, { crop: CropCode; cropName: string | null; output: YieldOutput; unit: "t" | "pcs"; yields: Map<Unit, number>; sold: number; valued: number; salesAmount: number; valuationAmount: number }>();
  const poolOf = (crop: CropCode, cropName: string | null, output: YieldOutput, unit: string) => {
    const k = `${cropKey(crop, cropName)}|${output}|${poolUnit(unit)}`;
    let p = pools.get(k);
    if (!p) {
      p = { crop, cropName: crop === "other" ? cropName : null, output, unit: poolUnit(unit), yields: new Map(), sold: 0, valued: 0, salesAmount: 0, valuationAmount: 0 };
      pools.set(k, p);
    }
    return [k, p] as const;
  };
  for (const y of input.yields) {
    const u = unitOf(y.fieldId, y.cropId);
    const crop = u.cropId ? cropById.get(u.cropId)! : null;
    if (!crop) {
      flagNoCrop(y.fieldId, "yields");
      continue;
    }
    const [, p] = poolOf(crop.crop, crop.name, y.output, y.unit);
    p.yields.set(u, (p.yields.get(u) ?? 0) + inPoolUnit(y.quantity, y.unit));
  }
  for (const r of input.revenues) {
    if (!harvestKinds.has(r.kind) || !r.crop || !r.unit || r.quantity === null) continue;
    const [, p] = poolOf(r.crop, r.cropName, r.output ?? "main", r.unit);
    const q = inPoolUnit(r.quantity, r.unit);
    if (r.kind === "sale") {
      p.sold += q;
      p.salesAmount += amount(r);
    } else {
      p.valued += q;
      p.valuationAmount += amount(r);
    }
  }
  const poolDtos: SalePoolDto[] = [];
  for (const [key, p] of pools) {
    const holders = [...p.yields.keys()];
    const weights = holders.map((u) => p.yields.get(u)!);
    const harvested = weights.reduce((a, b) => a + b, 0);
    const disposed = p.sold + p.valued;
    const value = p.salesAmount + p.valuationAmount;
    const H = scaled(harvested);
    const Q = scaled(disposed);
    // Sold beyond the recorded harvest cannot be put on a field.
    const fits = (x: number) => (Q > H ? share(x, H, Q) : x);
    const sales = fits(p.salesAmount);
    const valuation = fits(p.valuationAmount);
    const estimate = Q > 0n && Q < H ? share(value, H - Q, Q) : 0;
    const left = p.salesAmount - sales + (p.valuationAmount - valuation);
    unassigned.sales += p.salesAmount - sales;
    unassigned.valuation += p.valuationAmount - valuation;
    const label = { pool: key, crop: p.crop, cropName: p.cropName, output: p.output };
    if (holders.length) {
      const [s, v, e] = [allocate(sales, weights), allocate(valuation, weights), allocate(estimate, weights)];
      holders.forEach((u, i) => {
        const h = { pool: key, quantity: weights[i]!, sales: s?.[i] ?? 0, valuation: v?.[i] ?? 0, estimate: e?.[i] ?? 0 };
        u.acc.sales += h.sales;
        u.acc.valuation += h.valuation;
        u.acc.estimate += h.estimate;
        addHarvest(u.acc, h);
      });
    }
    if (left) gaps.push({ kind: "sold_without_yield", ...label, amount: left });
    if (harvested > 0 && disposed === 0) gaps.push({ kind: "unsold", ...label, quantity: harvested, unit: p.unit });
    if (estimate) gaps.push({ kind: "estimated", ...label, quantity: harvested - disposed, unit: p.unit, amount: estimate });
    poolDtos.push({ key, crop: p.crop, cropName: p.cropName, output: p.output, unit: p.unit, harvested, sold: p.sold, valued: p.valued, salesAmount: p.salesAmount, valuationAmount: p.valuationAmount, price: disposed > 0 ? value / disposed : null, estimate, unassigned: left });
  }

  // Spreads by hectares: over a crop's units, or over the farm's cropped area.
  const fieldsWithMain = new Set([...units.values()].filter((u) => u.role === "main").map((u) => u.fieldId));
  const farmUnits = [...units.values()].filter((u) => (u.areaHa ?? 0) > 0 && (u.role === "main" || (u.cropId === null && !fieldsWithMain.has(u.fieldId))));
  for (const s of spreads) {
    const over = s.crop ? [...units.values()].filter((u) => u.key === cropKey(s.crop!, s.cropName) && (u.areaHa ?? 0) > 0) : farmUnits;
    const parts = allocate(
      s.amount,
      over.map((u) => u.areaHa!),
    );
    if (!parts) {
      s.put(unassigned, s.amount, false);
      gaps.push({ kind: "unspread", crop: s.crop, cropName: s.crop === "other" ? s.cropName : null, amount: s.amount });
      continue;
    }
    over.forEach((u, i) => {
      if (parts[i]) s.put(u.acc, parts[i], true);
    });
  }

  // Rows.
  const all = [...units.values()];
  const yieldUnits = new Set(input.yields.filter((y) => y.output === "main").map((y) => `${y.fieldId}|${y.cropId ?? ""}`));
  const row = (key: string, of: Unit[], extra: Pick<ReportRowDto, "fieldId" | "fieldName" | "fieldDeleted" | "crop" | "cropName" | "areaHa">): ReportRowDto => {
    const acc = newAcc();
    for (const u of of) merge(acc, u.acc);
    return {
      key,
      ...extra,
      cropIds: of.flatMap((u) => (u.cropId ? [u.cropId] : [])),
      fieldIds: [...new Set(of.map((u) => u.fieldId))],
      breakdown: breakdown(acc),
      treatmentIds: acc.treatmentIds,
      items: [...acc.items.values()],
      harvest: [...acc.harvest.values()],
      noYield: of.some((u) => u.role === "main" && !yieldUnits.has(`${u.fieldId}|${u.cropId}`)),
    };
  };
  const nameOf = (id: string) => fieldById.get(id)?.name ?? "";
  const deletedOf = (id: string) => fieldById.get(id)?.deleted ?? false;
  const fieldIds = [...new Set(all.map((u) => u.fieldId))].sort((a, b) => nameOf(a).localeCompare(nameOf(b), "pl"));
  const fields = fieldIds.map((id) => row(id, all.filter((u) => u.fieldId === id), { fieldId: id, fieldName: nameOf(id), fieldDeleted: deletedOf(id), crop: null, cropName: null, areaHa: fieldById.get(id)?.areaHa ?? null }));
  const cropKeys = [...new Set(all.flatMap((u) => (u.key ? [u.key] : [])))].sort();
  const crops = cropKeys.map((k) => {
    const of = all.filter((u) => u.key === k);
    const first = cropById.get(of[0]!.cropId!)!;
    const areaHa = of.every((u) => u.areaHa !== null) ? Math.round(of.reduce((a, u) => a + u.areaHa!, 0) * 1e4) / 1e4 : null;
    return row(k, of, { fieldId: null, fieldName: null, fieldDeleted: false, crop: first.crop, cropName: first.crop === "other" ? first.name : null, areaHa });
  });
  const loose = all.filter((u) => !u.cropId);
  if (loose.length) crops.push(row("none", loose, { fieldId: null, fieldName: null, fieldDeleted: false, crop: null, cropName: null, areaHa: null }));

  for (const [fieldId, n] of noCrop) gaps.push({ kind: "no_crop", fieldId, fieldName: nameOf(fieldId), fieldDeleted: deletedOf(fieldId), ...n });
  for (const id of fieldIds) if (fieldById.get(id)?.areaHa == null) gaps.push({ kind: "no_area", fieldId: id, fieldName: nameOf(id), fieldDeleted: deletedOf(id) });

  const total = newAcc();
  for (const u of all) merge(total, u.acc);
  merge(total, unassigned);
  return {
    season: input.season,
    costBasis: input.costBasis,
    basisChosen,
    totals: breakdown(total),
    spreadAreaHa: Math.round(farmUnits.reduce((a, u) => a + u.areaHa!, 0) * 1e4) / 1e4,
    fields,
    crops,
    unassigned: breakdown(unassigned),
    treatments: input.treatments,
    pools: poolDtos,
    gaps,
  };
}
