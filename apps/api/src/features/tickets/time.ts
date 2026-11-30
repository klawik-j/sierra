import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { canWorkOnTicket, timeLogInput } from "@sierra/shared";
import { db } from "../../db/client.js";
import { timeLogs } from "../../db/schema.js";
import { logActivity } from "../../core/activity.js";
import { actorOf, allowed } from "../../core/context.js";
import { forbidden, notFound } from "../../core/errors.js";
import { loadTicket, touchTicket } from "./access.js";
import { orgRoute } from "../../core/route.js";

/** Time spent on a ticket. Always logged for the caller; independent of the daily working hours. */
export async function timeLogRoutes(app: FastifyInstance) {
  orgRoute(app, "POST /tickets/:id/time", async (req) => {
    const orgId = req.org.id;
    const { row, info, label } = await loadTicket(req, req.params.id);
    if (!canWorkOnTicket(actorOf(req), info)) throw forbidden();
    const body = timeLogInput.parse(req.body);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(timeLogs).values({ id, orgId, ticketId: row.id, userId: req.user.id, ...body });
      await touchTicket(tx, orgId, row.id);
      await logActivity(tx, { orgId, entityType: "ticket", entityId: row.id, entityLabel: label, actorId: req.user.id, action: "time", data: { minutes: body.minutes } });
    });
    return { id };
  });

  orgRoute(app, "DELETE /tickets/:id/time/:subId", async (req) => {
    const orgId = req.org.id;
    const { row } = await loadTicket(req, req.params.id);
    const [entry] = await db
      .select()
      .from(timeLogs)
      .where(and(eq(timeLogs.orgId, orgId), eq(timeLogs.ticketId, row.id), eq(timeLogs.id, req.params.subId)));
    if (!entry) throw notFound("Time log");
    if (entry.userId !== req.user.id && !allowed(req, "tickets.editAny")) throw forbidden();
    await db.delete(timeLogs).where(and(eq(timeLogs.orgId, orgId), eq(timeLogs.id, entry.id)));
    return { ok: true };
  });
}
