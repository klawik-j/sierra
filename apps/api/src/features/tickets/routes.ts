import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { canEditTicket, canViewTicket, canWorkOnTicket, ticketCreateInput, ticketInput } from "@sierra/shared";
import { db } from "../../db/client.js";
import { activity, checklistItems, comments, files, ticketAssets, ticketAssignees, ticketContacts, tickets, timeLogs } from "../../db/schema.js";
import { activityDto, logActivity, notify } from "../../core/activity.js";
import { actorOf, allowed, pickPresent, requireCap } from "../../core/context.js";
import { forbidden } from "../../core/errors.js";
import { loadTicket, touchTicket, type LoadedTicket } from "./access.js";
import { assertAssetIds } from "../assets/index.js";
import { assertContactIds } from "../contacts/index.js";
import { fileDto, type FileOwner, registerFileOwner } from "../files/index.js";
import { orgRoute } from "../../core/route.js";
import { nextTicketNumber } from "./numbering.js";
import { toDtos } from "./dto.js";
import { assertMembers, assertCategory } from "./refs.js";
import { categoryRoutes } from "./categories.js";
import { checklistRoutes } from "./checklist.js";
import { commentRoutes } from "./comments.js";
import { timeLogRoutes } from "./time.js";

/** Photos and documents on a ticket: whoever may work on the ticket may add and remove them, and each upload goes into its history. */
const ticketFiles: FileOwner<LoadedTicket> = {
  async access(req, ticketId, write) {
    const ticket = await loadTicket(req, ticketId);
    if (write && !canWorkOnTicket(actorOf(req), ticket.info)) throw forbidden();
    return ticket;
  },
  async uploaded(req, ticketId, file, ticket) {
    await touchTicket(db, req.org.id, ticketId);
    await logActivity(db, { orgId: req.org.id, entityType: "ticket", entityId: ticketId, entityLabel: ticket.label, actorId: req.user.id, action: file.isImage ? "photo" : "file", data: { tag: file.tag } });
  },
};

export async function ticketRoutes(app: FastifyInstance) {
  registerFileOwner("ticket", ticketFiles);

  orgRoute(app, "GET /tickets", async (req) => {
    const rows = await db
      .select()
      .from(tickets)
      .where(and(eq(tickets.orgId, req.org.id), isNull(tickets.deletedAt)))
      .orderBy(desc(tickets.createdAt));
    const dtos = await toDtos(req.org, rows, true);
    const actor = actorOf(req);
    return dtos.filter((t) => canViewTicket(actor, t));
  });

  orgRoute(app, "GET /tickets/:id", async (req) => {
    const orgId = req.org.id;
    const { row } = await loadTicket(req, req.params.id);
    const [[dto], checklist, commentRows, logRows, fileRows, activityRows] = await Promise.all([
      toDtos(req.org, [row]),
      db
        .select()
        .from(checklistItems)
        .where(and(eq(checklistItems.orgId, orgId), eq(checklistItems.ticketId, row.id)))
        .orderBy(asc(checklistItems.position)),
      db
        .select()
        .from(comments)
        .where(and(eq(comments.orgId, orgId), eq(comments.ticketId, row.id)))
        .orderBy(asc(comments.createdAt)),
      db
        .select()
        .from(timeLogs)
        .where(and(eq(timeLogs.orgId, orgId), eq(timeLogs.ticketId, row.id)))
        .orderBy(desc(timeLogs.date), desc(timeLogs.createdAt)),
      db
        .select()
        .from(files)
        .where(and(eq(files.orgId, orgId), eq(files.ownerType, "ticket"), eq(files.ownerId, row.id)))
        .orderBy(asc(files.createdAt)),
      db
        .select()
        .from(activity)
        .where(and(eq(activity.orgId, orgId), eq(activity.entityType, "ticket"), eq(activity.entityId, row.id)))
        .orderBy(desc(activity.createdAt))
        .limit(200),
    ]);
    return {
      ...dto,
      description: row.description,
      checklist: checklist.map((c) => ({ id: c.id, text: c.text, done: c.done, position: c.position })),
      comments: commentRows.map((c) => ({ id: c.id, authorId: c.authorId, body: c.body, createdAt: c.createdAt.toISOString() })),
      timeLogs: logRows.map((l) => ({ id: l.id, userId: l.userId, minutes: l.minutes, date: l.date, note: l.note, createdAt: l.createdAt.toISOString() })),
      files: fileRows.map(fileDto),
      activity: activityRows.map(activityDto),
    };
  });

  orgRoute(app, "POST /tickets", async (req) => {
    requireCap(req, "tickets.create");
    const orgId = req.org.id;
    const actorId = req.user.id;
    const { assigneeIds, assetIds, contactIds, checklist, ...fields } = ticketCreateInput.parse(req.body);
    if (!allowed(req, "tickets.assign") && assigneeIds.some((u) => u !== actorId)) throw forbidden("You can only assign tickets to yourself");
    await Promise.all([assertMembers(orgId, assigneeIds), assertAssetIds(orgId, assetIds), assertContactIds(orgId, contactIds), assertCategory(orgId, fields.categoryId)]);

    const id = randomUUID();
    const number = await db.transaction(async (tx) => {
      const next = await nextTicketNumber(tx, orgId);
      await tx.insert(tickets).values({ id, orgId, number: next, ...fields, reporterId: actorId, completedAt: fields.status === "done" ? new Date() : null });
      if (assigneeIds.length) await tx.insert(ticketAssignees).values([...new Set(assigneeIds)].map((userId) => ({ orgId, ticketId: id, userId })));
      if (assetIds.length) await tx.insert(ticketAssets).values([...new Set(assetIds)].map((assetId) => ({ orgId, ticketId: id, assetId })));
      if (contactIds.length) await tx.insert(ticketContacts).values([...new Set(contactIds)].map((contactId) => ({ orgId, ticketId: id, contactId })));
      if (checklist.length) await tx.insert(checklistItems).values(checklist.map((text, position) => ({ id: randomUUID(), orgId, ticketId: id, text, position })));
      await logActivity(tx, { orgId, entityType: "ticket", entityId: id, entityLabel: `${req.org.ticketPrefix}-${next} ${fields.title}`, actorId, action: "created" });
      await notify(tx, { orgId, ticketId: id, actorId, type: "assigned", userIds: assigneeIds });
      return next;
    });
    return { id, key: `${req.org.ticketPrefix}-${number}` };
  });

  orgRoute(app, "PATCH /tickets/:id", async (req) => {
    const orgId = req.org.id;
    const actorId = req.user.id;
    const actor = actorOf(req);
    const { row, info, key } = await loadTicket(req, req.params.id);
    const { assigneeIds, assetIds, contactIds, status, ...fields } = pickPresent(ticketInput.partial().parse(req.body), req.body);

    const definitionChanged = Object.keys(fields).length > 0 || assetIds !== undefined || contactIds !== undefined;
    if (definitionChanged && !canEditTicket(actor, info)) throw forbidden();
    const statusChanged = status !== undefined && status !== row.status;
    if (statusChanged && !canWorkOnTicket(actor, info)) throw forbidden();

    const added = [...new Set(assigneeIds)].filter((u) => !info.assigneeIds.includes(u));
    const removed = assigneeIds ? info.assigneeIds.filter((u) => !assigneeIds.includes(u)) : [];
    if (added.length || removed.length) {
      // Without the assign permission a member may only take or drop the ticket themselves.
      const onlySelf = [...added, ...removed].every((u) => u === actorId);
      if (!allowed(req, "tickets.assign") && !onlySelf) throw forbidden();
      await assertMembers(orgId, added);
    }
    await Promise.all([assetIds && assertAssetIds(orgId, assetIds), contactIds && assertContactIds(orgId, contactIds), assertCategory(orgId, fields.categoryId)]);

    const label = `${key} ${fields.title ?? row.title}`;
    const log = (tx: Parameters<typeof logActivity>[0], action: string, data?: Record<string, unknown>) =>
      logActivity(tx, { orgId, entityType: "ticket", entityId: row.id, entityLabel: label, actorId, action, data });

    await db.transaction(async (tx) => {
      const set: Partial<typeof tickets.$inferInsert> = { ...fields, updatedAt: new Date() };
      if (statusChanged) {
        set.status = status;
        set.completedAt = status === "done" ? new Date() : null;
      }
      await tx
        .update(tickets)
        .set(set)
        .where(and(eq(tickets.id, row.id), eq(tickets.orgId, orgId)));

      if (added.length) await tx.insert(ticketAssignees).values(added.map((userId) => ({ orgId, ticketId: row.id, userId })));
      if (removed.length) await tx.delete(ticketAssignees).where(and(eq(ticketAssignees.orgId, orgId), eq(ticketAssignees.ticketId, row.id), inArray(ticketAssignees.userId, removed)));
      if (assetIds) {
        await tx.delete(ticketAssets).where(and(eq(ticketAssets.orgId, orgId), eq(ticketAssets.ticketId, row.id)));
        if (assetIds.length) await tx.insert(ticketAssets).values([...new Set(assetIds)].map((assetId) => ({ orgId, ticketId: row.id, assetId })));
      }
      if (contactIds) {
        await tx.delete(ticketContacts).where(and(eq(ticketContacts.orgId, orgId), eq(ticketContacts.ticketId, row.id)));
        if (contactIds.length) await tx.insert(ticketContacts).values([...new Set(contactIds)].map((contactId) => ({ orgId, ticketId: row.id, contactId })));
      }

      if (statusChanged) {
        await log(tx, "status", { from: row.status, to: status });
        await notify(tx, { orgId, ticketId: row.id, actorId, type: "status", userIds: [row.reporterId, ...info.assigneeIds].filter((u): u is string => !!u), data: { from: row.status, to: status } });
      }
      if (added.length || removed.length) {
        await log(tx, "assigned", { added, removed });
        await notify(tx, { orgId, ticketId: row.id, actorId, type: "assigned", userIds: added });
      }
      if (fields.priority !== undefined && fields.priority !== row.priority) await log(tx, "priority", { from: row.priority, to: fields.priority });
      if (fields.dueDate !== undefined && fields.dueDate !== row.dueDate) await log(tx, "due", { from: row.dueDate, to: fields.dueDate });
      const edited = [
        ...(["title", "description", "categoryId", "estimateMinutes", "labels"] as const).filter((k) => fields[k] !== undefined && JSON.stringify(fields[k]) !== JSON.stringify(row[k])),
        ...(assetIds ? ["assets"] : []),
        ...(contactIds ? ["contacts"] : []),
      ];
      if (edited.length) await log(tx, "edited", { fields: edited });
    });
    return { ok: true };
  });

  orgRoute(app, "DELETE /tickets/:id", async (req) => {
    requireCap(req, "tickets.delete");
    const { row, label } = await loadTicket(req, req.params.id);
    await db.transaction(async (tx) => {
      await tx
        .update(tickets)
        .set({ deletedAt: new Date() })
        .where(and(eq(tickets.id, row.id), eq(tickets.orgId, req.org.id)));
      await logActivity(tx, { orgId: req.org.id, entityType: "ticket", entityId: row.id, entityLabel: label, actorId: req.user.id, action: "deleted" });
    });
    return { ok: true };
  });

  await commentRoutes(app);
  await checklistRoutes(app);
  await timeLogRoutes(app);
  await categoryRoutes(app);
}
