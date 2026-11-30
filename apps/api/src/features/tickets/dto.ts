import { and, count, eq, inArray, isNotNull, isNull, sql, type AnyColumn } from "drizzle-orm";
import type { Priority, TicketDto, TicketStatus } from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, checklistItems, comments, contacts, files, ticketAssets, ticketAssignees, ticketContacts, timeLogs } from "../../db/schema.js";
import type { OrgContext } from "../../core/context.js";
import type { TicketRow } from "./access.js";

function groupBy<T extends { ticketId: string }>(items: T[]) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(item.ticketId);
    if (list) list.push(item);
    else map.set(item.ticketId, [item]);
  }
  return map;
}

/** Ticket rows -> DTOs with links and counters. `all` skips the id filter when the rows are the whole organization. */
export async function toDtos(org: OrgContext, rows: TicketRow[], all = false): Promise<TicketDto[]> {
  if (!rows.length) return [];
  const orgId = org.id;
  const ids = rows.map((r) => r.id);
  const within = (col: AnyColumn) => (all ? undefined : inArray(col, ids));
  const [assigneeRows, assetRows, contactRows, commentRows, checkRows, timeRows, photoRows] = await Promise.all([
    db
      .select({ ticketId: ticketAssignees.ticketId, userId: ticketAssignees.userId })
      .from(ticketAssignees)
      .where(and(eq(ticketAssignees.orgId, orgId), within(ticketAssignees.ticketId))),
    db
      .select({ ticketId: ticketAssets.ticketId, assetId: ticketAssets.assetId })
      .from(ticketAssets)
      .innerJoin(assets, eq(assets.id, ticketAssets.assetId))
      .where(and(eq(ticketAssets.orgId, orgId), isNull(assets.deletedAt), within(ticketAssets.ticketId))),
    db
      .select({ ticketId: ticketContacts.ticketId, contactId: ticketContacts.contactId })
      .from(ticketContacts)
      .innerJoin(contacts, eq(contacts.id, ticketContacts.contactId))
      .where(and(eq(ticketContacts.orgId, orgId), isNull(contacts.deletedAt), within(ticketContacts.ticketId))),
    db
      .select({ ticketId: comments.ticketId, n: count() })
      .from(comments)
      .where(and(eq(comments.orgId, orgId), within(comments.ticketId)))
      .groupBy(comments.ticketId),
    db
      .select({ ticketId: checklistItems.ticketId, total: count(), done: sql<number>`count(*) filter (where ${checklistItems.done})`.mapWith(Number) })
      .from(checklistItems)
      .where(and(eq(checklistItems.orgId, orgId), within(checklistItems.ticketId)))
      .groupBy(checklistItems.ticketId),
    db
      .select({ ticketId: timeLogs.ticketId, minutes: sql<number>`coalesce(sum(${timeLogs.minutes}), 0)`.mapWith(Number) })
      .from(timeLogs)
      .where(and(eq(timeLogs.orgId, orgId), within(timeLogs.ticketId)))
      .groupBy(timeLogs.ticketId),
    db
      .select({ ticketId: files.ownerId, n: count() })
      .from(files)
      .where(and(eq(files.orgId, orgId), eq(files.ownerType, "ticket"), isNotNull(files.previewKey), within(files.ownerId)))
      .groupBy(files.ownerId),
  ]);
  const assignees = groupBy(assigneeRows);
  const linkedAssets = groupBy(assetRows);
  const linkedContacts = groupBy(contactRows);
  const one = <T extends { ticketId: string }>(items: T[]) => new Map(items.map((i) => [i.ticketId, i]));
  const commentsBy = one(commentRows);
  const checksBy = one(checkRows);
  const timeBy = one(timeRows);
  const photosBy = one(photoRows);
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    key: `${org.ticketPrefix}-${r.number}`,
    title: r.title,
    status: r.status as TicketStatus,
    priority: r.priority as Priority,
    categoryId: r.categoryId,
    reporterId: r.reporterId,
    assigneeIds: (assignees.get(r.id) ?? []).map((a) => a.userId),
    assetIds: (linkedAssets.get(r.id) ?? []).map((a) => a.assetId),
    contactIds: (linkedContacts.get(r.id) ?? []).map((c) => c.contactId),
    dueDate: r.dueDate,
    estimateMinutes: r.estimateMinutes,
    spentMinutes: timeBy.get(r.id)?.minutes ?? 0,
    labels: r.labels,
    commentCount: commentsBy.get(r.id)?.n ?? 0,
    photoCount: photosBy.get(r.id)?.n ?? 0,
    checklistTotal: checksBy.get(r.id)?.total ?? 0,
    checklistDone: checksBy.get(r.id)?.done ?? 0,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    completedAt: r.completedAt?.toISOString() ?? null,
  }));
}
