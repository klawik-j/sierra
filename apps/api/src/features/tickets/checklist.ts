import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { canWorkOnTicket, checklistItemInput, checklistItemUpdate } from "@sierra/shared";
import { db } from "../../db/client.js";
import { checklistItems } from "../../db/schema.js";
import { actorOf, pickPresent } from "../../core/context.js";
import { forbidden, notFound } from "../../core/errors.js";
import { loadTicket, touchTicket } from "./access.js";
import { orgRoute } from "../../core/route.js";

/** The checklist inside a ticket. */
export async function checklistRoutes(app: FastifyInstance) {
  orgRoute(app, "POST /tickets/:id/checklist", async (req) => {
    const orgId = req.org.id;
    const { row, info } = await loadTicket(req, req.params.id);
    if (!canWorkOnTicket(actorOf(req), info)) throw forbidden();
    const body = checklistItemInput.parse(req.body);
    const [{ next }] = await db
      .select({ next: sql<number>`coalesce(max(${checklistItems.position}), -1) + 1`.mapWith(Number) })
      .from(checklistItems)
      .where(and(eq(checklistItems.orgId, orgId), eq(checklistItems.ticketId, row.id)));
    const id = randomUUID();
    await db.insert(checklistItems).values({ id, orgId, ticketId: row.id, text: body.text, position: next });
    await touchTicket(db, orgId, row.id);
    return { id };
  });

  orgRoute(app, "PATCH /tickets/:id/checklist/:subId", async (req) => {
    const orgId = req.org.id;
    const { row, info } = await loadTicket(req, req.params.id);
    if (!canWorkOnTicket(actorOf(req), info)) throw forbidden();
    const patch = pickPresent(checklistItemUpdate.partial().parse(req.body), req.body);
    if (!Object.keys(patch).length) return { ok: true };
    const rows = await db
      .update(checklistItems)
      .set(patch)
      .where(and(eq(checklistItems.orgId, orgId), eq(checklistItems.ticketId, row.id), eq(checklistItems.id, req.params.subId)))
      .returning({ id: checklistItems.id });
    if (!rows.length) throw notFound("Checklist item");
    await touchTicket(db, orgId, row.id);
    return { ok: true };
  });

  orgRoute(app, "DELETE /tickets/:id/checklist/:subId", async (req) => {
    const orgId = req.org.id;
    const { row, info } = await loadTicket(req, req.params.id);
    if (!canWorkOnTicket(actorOf(req), info)) throw forbidden();
    await db.delete(checklistItems).where(and(eq(checklistItems.orgId, orgId), eq(checklistItems.ticketId, row.id), eq(checklistItems.id, req.params.subId)));
    return { ok: true };
  });
}
