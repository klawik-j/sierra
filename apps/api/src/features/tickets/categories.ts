import { randomUUID } from "node:crypto";
import { and, count, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { categoryInput } from "@sierra/shared";
import { db } from "../../db/client.js";
import { categories } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";

/** Ticket categories of the farm. They are read with the rest of the reference data, from `GET /bootstrap`. */
export async function categoryRoutes(app: FastifyInstance) {
  orgRoute(app, "POST /categories", async (req) => {
    requireCap(req, "categories.manage");
    const body = categoryInput.parse(req.body);
    const [{ n }] = await db.select({ n: count() }).from(categories).where(eq(categories.orgId, req.org.id));
    const id = randomUUID();
    await db.insert(categories).values({ id, orgId: req.org.id, ...body, sortOrder: n });
    return { id };
  });

  orgRoute(app, "PATCH /categories/:id", async (req) => {
    requireCap(req, "categories.manage");
    const body = categoryInput.parse(req.body);
    const rows = await db
      .update(categories)
      .set(body)
      .where(and(eq(categories.id, req.params.id), eq(categories.orgId, req.org.id)))
      .returning({ id: categories.id });
    if (!rows.length) throw notFound("Category");
    return { ok: true };
  });

  orgRoute(app, "DELETE /categories/:id", async (req) => {
    requireCap(req, "categories.manage");
    await db.delete(categories).where(and(eq(categories.id, req.params.id), eq(categories.orgId, req.org.id)));
    return { ok: true };
  });
}
