import { randomUUID } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  sameUnitKind,
  stockDetail,
  stockEntryInput,
  stockListed,
  stockMinimumInput,
  stockSummary,
  type ProductKind,
  type ProductUnit,
  type StockEntryDto,
  type StockEntryKind,
  type StockInput,
  type StockUseIn,
  type TreatmentKind,
} from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, products, purchaseLines, purchases, registerProducts, stockEntries, treatmentProducts, treatments } from "../../db/schema.js";
import { allowed, requireCap } from "../../core/context.js";
import { badRequest, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { loadSettings } from "../economics/index.js";

const pad = (n: number) => String(n).padStart(2, "0");
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** A product of the farm, archived ones included (their stock is still there); another farm's is 404. */
async function findProduct(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.orgId, orgId), eq(products.id, id)));
  if (!row) throw notFound("Product");
  return row;
}

async function findEntry(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(stockEntries)
    .where(and(eq(stockEntries.orgId, orgId), eq(stockEntries.id, id)));
  if (!row) throw notFound("Stock entry");
  return row;
}

const entryDto = (r: typeof stockEntries.$inferSelect): StockEntryDto => ({
  id: r.id,
  productId: r.productId,
  kind: r.kind as StockEntryKind,
  date: r.date,
  quantity: r.quantity,
  unit: r.unit as ProductUnit,
  note: r.note,
  createdBy: r.createdBy,
  createdAt: r.createdAt.toISOString(),
});

function groupBy<T>(list: T[], key: (x: T) => string) {
  const map = new Map<string, T[]>();
  for (const x of list) map.set(key(x), [...(map.get(key(x)) ?? []), x]);
  return map;
}

/** Everything the stock of the farm's products (or of one) is worked out from. Money only for `economics.manage`. */
async function stockInputs(req: FastifyRequest, productId?: string): Promise<StockInput[]> {
  const orgId = req.org.id;
  const [rows, lines, uses, entries, settings] = await Promise.all([
    db
      .select({ p: products, entry: registerProducts })
      .from(products)
      .leftJoin(registerProducts, eq(registerProducts.id, products.registerId))
      .where(and(eq(products.orgId, orgId), productId ? eq(products.id, productId) : undefined)),
    db
      .select({ line: purchaseLines, doc: purchases })
      .from(purchaseLines)
      .innerJoin(purchases, eq(purchases.id, purchaseLines.purchaseId))
      .where(and(eq(purchaseLines.orgId, orgId), productId ? eq(purchaseLines.productId, productId) : isNotNull(purchaseLines.productId))),
    db
      .select({ line: treatmentProducts, t: treatments, fieldName: assets.name, fieldDeletedAt: assets.deletedAt })
      .from(treatmentProducts)
      .innerJoin(treatments, eq(treatments.id, treatmentProducts.treatmentId))
      .innerJoin(assets, eq(assets.id, treatments.fieldId))
      .where(and(eq(treatmentProducts.orgId, orgId), productId ? eq(treatmentProducts.productId, productId) : undefined)),
    db
      .select()
      .from(stockEntries)
      .where(and(eq(stockEntries.orgId, orgId), productId ? eq(stockEntries.productId, productId) : undefined)),
    allowed(req, "economics.manage") ? loadSettings(orgId) : null,
  ]);
  const linesBy = groupBy(lines, (l) => l.line.productId!);
  const usesBy = groupBy(uses, (u) => u.line.productId);
  const entriesBy = groupBy(entries, (e) => e.productId);
  const day = today();
  return rows.map(({ p, entry }) => {
    const own = usesBy.get(p.id) ?? [];
    const use = (u: (typeof own)[number]): StockUseIn => ({
      treatmentId: u.t.id,
      groupId: u.t.groupId,
      kind: u.t.kind as TreatmentKind,
      date: u.t.date,
      createdAt: u.t.createdAt.toISOString(),
      fieldId: u.t.fieldId,
      fieldName: u.fieldName,
      fieldDeleted: !!u.fieldDeletedAt,
      quantity: u.line.quantity,
    });
    return {
      product: { id: p.id, name: p.name, kind: p.kind as ProductKind, unit: p.unit as ProductUnit, archived: !!p.deletedAt, minQuantity: p.stockMin, register: entry },
      purchases: (linesBy.get(p.id) ?? []).map(({ line, doc }) => ({
        id: line.id,
        purchaseId: doc.id,
        date: doc.date,
        createdAt: doc.createdAt.toISOString(),
        counterparty: doc.counterparty,
        documentNo: doc.documentNo,
        quantity: line.quantity,
        unit: line.unit as ProductUnit,
        netAmount: line.netAmount,
        grossAmount: line.grossAmount,
      })),
      uses: own.filter((u) => u.t.status === "done").map(use),
      planned: own.filter((u) => u.t.status === "planned").map(use),
      entries: (entriesBy.get(p.id) ?? []).map(entryDto),
      basis: settings?.costBasis ?? null,
      today: day,
    };
  });
}

/** An entry's unit must convert to its product's, so the stock can be counted in the product's unit. */
function parseEntry(raw: unknown, productUnit: string) {
  const body = stockEntryInput.parse(raw);
  if (!sameUnitKind(body.unit, productUnit)) throw badRequest("unit_mismatch", "The unit does not convert to the product's unit");
  return body;
}

/** Stock levels: purchases − done treatments ± opening stocks and counts, per product. Quantities for every member. */
export async function stockRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /stock", async (req) => {
    const list = (await stockInputs(req)).map(stockSummary).filter(stockListed);
    return list.sort((a, b) => a.name.localeCompare(b.name, "pl"));
  });

  orgRoute(app, "GET /stock/:productId", async (req) => {
    await findProduct(req.org.id, req.params.productId);
    const [input] = await stockInputs(req, req.params.productId);
    return stockDetail(input!);
  });

  orgRoute(app, "POST /stock/:productId/entries", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const product = await findProduct(orgId, req.params.productId);
    const body = parseEntry(req.body, product.unit);
    const id = randomUUID();
    await db.insert(stockEntries).values({ id, orgId, productId: product.id, ...body, createdBy: req.user.id });
    return { id };
  });

  orgRoute(app, "PUT /stock/entries/:id", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const row = await findEntry(orgId, req.params.id);
    const product = await findProduct(orgId, row.productId);
    const body = parseEntry(req.body, product.unit);
    await db
      .update(stockEntries)
      .set({ ...body, updatedAt: new Date() })
      .where(and(eq(stockEntries.orgId, orgId), eq(stockEntries.id, row.id)));
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /stock/entries/:id", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const row = await findEntry(orgId, req.params.id);
    await db.delete(stockEntries).where(and(eq(stockEntries.orgId, orgId), eq(stockEntries.id, row.id)));
    return { ok: true as const };
  });

  orgRoute(app, "PUT /stock/:productId/minimum", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const product = await findProduct(orgId, req.params.productId);
    const { minQuantity } = stockMinimumInput.parse(req.body);
    await db
      .update(products)
      .set({ stockMin: minQuantity, updatedAt: new Date() })
      .where(and(eq(products.orgId, orgId), eq(products.id, product.id)));
    return { ok: true as const };
  });
}
