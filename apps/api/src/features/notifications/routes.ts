import { and, desc, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { NotificationType } from "@sierra/shared";
import { db } from "../../db/client.js";
import { activity, notifications, tickets } from "../../db/schema.js";
import { orgRoute } from "../../core/route.js";
import { activityDto } from "../../core/activity.js";
import { visibleTicketIds } from "../tickets/index.js";

/** A person's own in-app notifications in this farm. */
async function notificationRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /notifications", async (req) => {
    const rows = await db
      .select({ n: notifications, number: tickets.number, title: tickets.title })
      .from(notifications)
      .leftJoin(tickets, eq(tickets.id, notifications.ticketId))
      .where(and(eq(notifications.orgId, req.org.id), eq(notifications.userId, req.user.id)))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
    return rows.map(({ n, number, title }) => ({
      id: n.id,
      type: n.type as NotificationType,
      ticketId: n.ticketId,
      ticketKey: number === null ? null : `${req.org.ticketPrefix}-${number}`,
      ticketTitle: title,
      actorId: n.actorId,
      data: n.data,
      readAt: n.readAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
    }));
  });

  orgRoute(app, "POST /notifications/read", async (req) => {
    const sent = (req.body as { id?: unknown } | null)?.id;
    const id = typeof sent === "string" ? sent : null;
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.orgId, req.org.id), eq(notifications.userId, req.user.id), isNull(notifications.readAt), id ? eq(notifications.id, id) : undefined));
    return { ok: true };
  });
}

/** The farm's change history, as far as the caller may see the tickets it is about. */
async function activityRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /activity", async (req) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 30, 1), 100);
    const visible = await visibleTicketIds(req);
    const rows = await db
      .select()
      .from(activity)
      .where(and(eq(activity.orgId, req.org.id), req.query.assetId ? and(eq(activity.entityType, "asset"), eq(activity.entityId, req.query.assetId)) : undefined))
      .orderBy(desc(activity.createdAt))
      .limit(visible ? 500 : limit);
    return rows
      .filter((a) => a.entityType !== "ticket" || !visible || visible.has(a.entityId))
      .slice(0, limit)
      .map(activityDto);
  });
}

/** Notifications and the change history feed. */
export async function notificationAndActivityRoutes(app: FastifyInstance) {
  await notificationRoutes(app);
  await activityRoutes(app);
}
