import { randomUUID } from "node:crypto";
import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { productInput, sameUnitKind, type ProductDto, type ProductKind, type ProductUnit } from "@sierra/shared";
import { db } from "../../db/client.js";
import { products, purchaseLines, treatmentProducts } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { badRequest, HttpError, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";

async function findProduct(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(products)
    .where(and(eq(products.orgId, orgId), eq(products.id, id), isNull(products.deletedAt)));
  if (!row) throw notFound("Product");
  return row;
}

const purchaseCount = async (orgId: string, productId: string) => (await db.select({ n: count() }).from(purchaseLines).where(and(eq(purchaseLines.orgId, orgId), eq(purchaseLines.productId, productId))))[0]!.n;

const useCount = async (orgId: string, productId: string) => (await db.select({ n: count() }).from(treatmentProducts).where(and(eq(treatmentProducts.orgId, orgId), eq(treatmentProducts.productId, productId))))[0]!.n;

/** Throws unless every id is a product of the farm that is not archived. */
export async function assertProductIds(orgId: string, ids: string[]) {
  const wanted = [...new Set(ids)];
  if (!wanted.length) return;
  const rows = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.orgId, orgId), inArray(products.id, wanted), isNull(products.deletedAt)));
  if (rows.length !== wanted.length) throw badRequest("invalid_reference", "Unknown product");
}

export async function productRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /products", async (req) => {
    const orgId = req.org.id;
    const [rows, uses] = await Promise.all([
      db.select().from(products).where(eq(products.orgId, orgId)).orderBy(asc(products.name)),
      db.select({ productId: treatmentProducts.productId, n: count() }).from(treatmentProducts).where(eq(treatmentProducts.orgId, orgId)).groupBy(treatmentProducts.productId),
    ]);
    const used = new Map(uses.map((u) => [u.productId, u.n]));
    return rows.map(
      (r): ProductDto => ({
        id: r.id,
        name: r.name,
        kind: r.kind as ProductKind,
        unit: r.unit as ProductUnit,
        registrationNo: r.registrationNo,
        activeSubstance: r.activeSubstance,
        notes: r.notes,
        archived: !!r.deletedAt,
        useCount: used.get(r.id) ?? 0,
        createdAt: r.createdAt.toISOString(),
      }),
    );
  });

  // Whoever records a treatment may add the product that is missing from the list; keeping the list tidy is for managers.
  orgRoute(app, "POST /products", async (req) => {
    requireCap(req, "fieldwork.record");
    const body = productInput.parse(req.body);
    const id = randomUUID();
    await db.insert(products).values({ id, orgId: req.org.id, ...body });
    return { id };
  });

  orgRoute(app, "PUT /products/:id", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const row = await findProduct(orgId, req.params.id);
    const body = productInput.parse(req.body);
    // Recorded quantities are in the product's unit; changing it would silently change what they mean.
    if (body.unit !== row.unit && (await useCount(orgId, row.id)) > 0) throw new HttpError(409, "product_unit_locked", "The product is used in treatments, so its unit cannot change");
    // Purchases keep their own unit; they only need the product's to stay convertible (kg and t, not kg and l).
    if (!sameUnitKind(body.unit, row.unit) && (await purchaseCount(orgId, row.id)) > 0) throw new HttpError(409, "product_unit_locked", "The product has purchases in another kind of unit");
    await db
      .update(products)
      .set({ ...body, updatedAt: new Date() })
      .where(and(eq(products.orgId, orgId), eq(products.id, row.id)));
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /products/:id", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const row = await findProduct(orgId, req.params.id);
    const archived = (await useCount(orgId, row.id)) > 0 || (await purchaseCount(orgId, row.id)) > 0;
    if (archived) {
      await db
        .update(products)
        .set({ deletedAt: new Date() })
        .where(and(eq(products.orgId, orgId), eq(products.id, row.id)));
    } else {
      await db.delete(products).where(and(eq(products.orgId, orgId), eq(products.id, row.id)));
    }
    return { ok: true as const, archived };
  });
}
