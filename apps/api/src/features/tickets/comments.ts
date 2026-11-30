import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { commentInput } from "@sierra/shared";
import { db } from "../../db/client.js";
import { comments, users } from "../../db/schema.js";
import { logActivity, notify } from "../../core/activity.js";
import { allowed } from "../../core/context.js";
import { forbidden, notFound } from "../../core/errors.js";
import { loadTicket, touchTicket } from "./access.js";
import { activeMemberIds } from "../team/index.js";
import { orgRoute } from "../../core/route.js";

/** Comments on a ticket, with @mentions. */
export async function commentRoutes(app: FastifyInstance) {
  orgRoute(app, "POST /tickets/:id/comments", async (req) => {
    const orgId = req.org.id;
    const actorId = req.user.id;
    const { row, info, label } = await loadTicket(req, req.params.id);
    const body = commentInput.parse(req.body);
    const members = await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, [...(await activeMemberIds(orgId))]));
    const mentioned = members.filter((m) => body.body.includes(`@${m.name}`)).map((m) => m.id);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(comments).values({ id, orgId, ticketId: row.id, authorId: actorId, body: body.body });
      await touchTicket(tx, orgId, row.id);
      await logActivity(tx, { orgId, entityType: "ticket", entityId: row.id, entityLabel: label, actorId, action: "commented" });
      await notify(tx, { orgId, ticketId: row.id, actorId, type: "mention", userIds: mentioned });
      const involved = [row.reporterId, ...info.assigneeIds].filter((u): u is string => !!u && !mentioned.includes(u));
      await notify(tx, { orgId, ticketId: row.id, actorId, type: "comment", userIds: involved });
    });
    return { id };
  });

  orgRoute(app, "DELETE /tickets/:id/comments/:subId", async (req) => {
    const orgId = req.org.id;
    const { row } = await loadTicket(req, req.params.id);
    const [comment] = await db
      .select()
      .from(comments)
      .where(and(eq(comments.orgId, orgId), eq(comments.ticketId, row.id), eq(comments.id, req.params.subId)));
    if (!comment) throw notFound("Comment");
    if (comment.authorId !== req.user.id && !allowed(req, "tickets.editAny")) throw forbidden();
    await db.delete(comments).where(and(eq(comments.orgId, orgId), eq(comments.id, comment.id)));
    return { ok: true };
  });
}
