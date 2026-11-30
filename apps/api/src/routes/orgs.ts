import { randomUUID } from "node:crypto";
import { and, asc, count, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { categoryInput, defaultOrgSettings, orgInput } from "@sierra/shared";
import { db } from "../db/client.js";
import { categories, organizations } from "../db/schema.js";
import { pickPresent, requireCap } from "../core/context.js";
import { notFound } from "../core/errors.js";
import { orgRoute, rootRoute } from "../core/route.js";
import { listMembers } from "../features/team/index.js";

export async function orgRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /bootstrap", async (req) => {
    const orgId = req.org.id;
    const [[org], members, cats] = await Promise.all([
      db.select().from(organizations).where(eq(organizations.id, orgId)),
      listMembers(orgId),
      db.select({ id: categories.id, name: categories.name, color: categories.color }).from(categories).where(eq(categories.orgId, orgId)).orderBy(asc(categories.sortOrder), asc(categories.name)),
    ]);
    return {
      org: { id: org.id, name: org.name, ticketPrefix: org.ticketPrefix, address: org.address, phone: org.phone, settings: { ...defaultOrgSettings, ...org.settings } },
      role: req.org.role,
      members,
      categories: cats,
    };
  });

  rootRoute(app, "PATCH /api/o/:orgId", async (req) => {
    requireCap(req, "org.manage");
    const patch = pickPresent(orgInput.partial().parse(req.body), req.body);
    if (Object.keys(patch).length) await db.update(organizations).set(patch).where(eq(organizations.id, req.org.id));
    return { ok: true };
  });

  // ---- Categories -------------------------------------------------------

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
