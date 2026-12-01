import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { purchaseInput, sameUnitKind, type DocumentSource, type PurchaseDto, type ProductUnit } from "@sierra/shared";
import { db } from "../../db/client.js";
import { products, purchaseLines, purchases } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { badRequest, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { assertContact } from "./access.js";

async function purchaseDtos(orgId: string, ids?: string[]): Promise<PurchaseDto[]> {
  const rows = await db
    .select()
    .from(purchases)
    .where(and(eq(purchases.orgId, orgId), ids ? inArray(purchases.id, ids) : undefined))
    .orderBy(desc(purchases.date), desc(purchases.createdAt));
  if (!rows.length) return [];
  const lines = await db
    .select({ line: purchaseLines, productName: products.name, productUnit: products.unit })
    .from(purchaseLines)
    .leftJoin(products, eq(products.id, purchaseLines.productId))
    .where(
      and(
        eq(purchaseLines.orgId, orgId),
        inArray(
          purchaseLines.purchaseId,
          rows.map((r) => r.id),
        ),
      ),
    )
    .orderBy(asc(purchaseLines.position));
  return rows.map((p) => {
    const own = lines.filter((l) => l.line.purchaseId === p.id);
    return {
      id: p.id,
      date: p.date,
      counterparty: p.counterparty,
      contactId: p.contactId,
      documentNo: p.documentNo,
      source: p.source as DocumentSource,
      sourceRef: p.sourceRef,
      notes: p.notes,
      lines: own.map(({ line: l, productName, productUnit }) => ({
        id: l.id,
        productId: l.productId,
        productName,
        productUnit: productUnit as ProductUnit | null,
        description: l.description,
        quantity: l.quantity,
        unit: l.unit as ProductUnit,
        netAmount: l.netAmount,
        vatRate: l.vatRate,
        grossAmount: l.grossAmount,
      })),
      netTotal: own.reduce((sum, l) => sum + l.line.netAmount, 0),
      grossTotal: own.reduce((sum, l) => sum + l.line.grossAmount, 0),
      createdBy: p.createdBy,
      createdAt: p.createdAt.toISOString(),
    };
  });
}

/**
 * Checks the lines' products (of the farm; archived ones only when the purchase already had them) and that each line's
 * unit converts to its product's unit, so a price per product unit can be worked out.
 */
async function checkLines(orgId: string, lines: { productId: string; unit: string }[], kept: Set<string>) {
  const ids = [...new Set(lines.map((l) => l.productId))];
  const rows = await db
    .select({ id: products.id, unit: products.unit, deletedAt: products.deletedAt })
    .from(products)
    .where(and(eq(products.orgId, orgId), inArray(products.id, ids)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const l of lines) {
    const p = byId.get(l.productId);
    if (!p || (p.deletedAt && !kept.has(p.id))) throw badRequest("invalid_reference", "Unknown product");
    if (!sameUnitKind(l.unit, p.unit)) throw badRequest("unit_mismatch", "The unit does not convert to the product's unit");
  }
}

async function findPurchase(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(purchases)
    .where(and(eq(purchases.orgId, orgId), eq(purchases.id, id)));
  if (!row) throw notFound("Purchase");
  return row;
}

export async function purchaseRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /purchases", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const { productId } = req.query;
    if (!productId) return purchaseDtos(orgId);
    const hits = await db
      .selectDistinct({ id: purchaseLines.purchaseId })
      .from(purchaseLines)
      .where(and(eq(purchaseLines.orgId, orgId), eq(purchaseLines.productId, productId)));
    return hits.length
      ? purchaseDtos(
          orgId,
          hits.map((h) => h.id),
        )
      : [];
  });

  orgRoute(app, "POST /purchases", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const body = purchaseInput.parse(req.body);
    await checkLines(orgId, body.lines, new Set());
    await assertContact(orgId, body.contactId);
    const id = randomUUID();
    const { lines, ...doc } = body;
    await db.transaction(async (tx) => {
      await tx.insert(purchases).values({ id, orgId, ...doc, source: "manual", createdBy: req.user.id });
      await tx.insert(purchaseLines).values(lines.map((l, position) => ({ id: randomUUID(), orgId, purchaseId: id, position, ...l })));
    });
    return { id };
  });

  // Replaces the document and all its lines.
  orgRoute(app, "PUT /purchases/:id", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const row = await findPurchase(orgId, req.params.id);
    const body = purchaseInput.parse(req.body);
    const had = await db
      .select({ productId: purchaseLines.productId })
      .from(purchaseLines)
      .where(and(eq(purchaseLines.orgId, orgId), eq(purchaseLines.purchaseId, row.id)));
    await checkLines(orgId, body.lines, new Set(had.flatMap((h) => (h.productId ? [h.productId] : []))));
    if (body.contactId !== row.contactId) await assertContact(orgId, body.contactId);
    const { lines, ...doc } = body;
    await db.transaction(async (tx) => {
      await tx
        .update(purchases)
        .set({ ...doc, updatedAt: new Date() })
        .where(and(eq(purchases.orgId, orgId), eq(purchases.id, row.id)));
      await tx.delete(purchaseLines).where(and(eq(purchaseLines.orgId, orgId), eq(purchaseLines.purchaseId, row.id)));
      await tx.insert(purchaseLines).values(lines.map((l, position) => ({ id: randomUUID(), orgId, purchaseId: row.id, position, ...l })));
    });
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /purchases/:id", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const row = await findPurchase(orgId, req.params.id);
    await db.delete(purchases).where(and(eq(purchases.orgId, orgId), eq(purchases.id, row.id)));
    return { ok: true as const };
  });
}
