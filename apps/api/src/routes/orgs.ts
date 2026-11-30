import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { defaultOrgSettings, orgInput } from "@sierra/shared";
import { db } from "../db/client.js";
import { categories, organizations } from "../db/schema.js";
import { pickPresent, requireCap } from "../core/context.js";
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
}
