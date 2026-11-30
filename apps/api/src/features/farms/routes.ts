import { asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { defaultOrgSettings, orgCreateInput, orgInput } from "@sierra/shared";
import { db } from "../../db/client.js";
import { categories, organizations } from "../../db/schema.js";
import { pickPresent, requireCap } from "../../core/context.js";
import { HttpError } from "../../core/errors.js";
import { orgRoute, rootRoute } from "../../core/route.js";
import { createOrganization, signupAllowed } from "./create.js";
import { listMembers } from "../team/index.js";

/** The farm itself: what the web app loads first, its settings, and starting another farm. */
export async function farmRoutes(app: FastifyInstance) {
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

  /** An existing user starts another farm and becomes its owner. */
  rootRoute(app, "POST /api/orgs", async (req) => {
    if (!signupAllowed()) throw new HttpError(403, "signup_disabled", "Creating organizations is disabled");
    const body = orgCreateInput.parse(req.body);
    const id = await db.transaction((tx) => createOrganization(tx, { name: body.name, ownerId: req.user.id, locale: req.user.locale }));
    return { id };
  });
}
