import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { FastifyRequest } from "fastify";
import { canViewTicket, type TicketAccessInfo } from "@sierra/shared";
import { db, type DB, type Tx } from "../../db/client.js";
import { ticketAssignees, tickets } from "../../db/schema.js";
import { actorOf, allowed } from "../../core/context.js";
import { notFound } from "../../core/errors.js";

export type TicketRow = typeof tickets.$inferSelect;

export interface LoadedTicket {
  row: TicketRow;
  info: TicketAccessInfo & { assigneeIds: string[] };
  key: string;
  /** "SRA-12 Title" — stored with activity entries. */
  label: string;
}

/** Loads a ticket of the request's organization; 404 when it does not exist or the caller may not see it. */
export async function loadTicket(req: FastifyRequest, id: string): Promise<LoadedTicket> {
  const orgId = req.org.id;
  const [row] = await db
    .select()
    .from(tickets)
    .where(and(eq(tickets.id, id), eq(tickets.orgId, orgId), isNull(tickets.deletedAt)));
  if (!row) throw notFound("Ticket");
  const assignees = await db
    .select({ userId: ticketAssignees.userId })
    .from(ticketAssignees)
    .where(and(eq(ticketAssignees.orgId, orgId), eq(ticketAssignees.ticketId, id)));
  const info = { reporterId: row.reporterId, assigneeIds: assignees.map((a) => a.userId) };
  if (!canViewTicket(actorOf(req), info)) throw notFound("Ticket");
  const key = `${req.org.ticketPrefix}-${row.number}`;
  return { row, info, key, label: `${key} ${row.title}` };
}

export async function touchTicket(conn: DB | Tx, orgId: string, id: string) {
  await conn
    .update(tickets)
    .set({ updatedAt: new Date() })
    .where(and(eq(tickets.id, id), eq(tickets.orgId, orgId)));
}

/** Ticket ids a restricted employee may see; null means "everything". */
export async function visibleTicketIds(req: FastifyRequest): Promise<Set<string> | null> {
  if (allowed(req, "tickets.viewAll")) return null;
  const mine = db.select({ id: ticketAssignees.ticketId }).from(ticketAssignees).where(and(eq(ticketAssignees.orgId, req.org.id), eq(ticketAssignees.userId, req.user.id)));
  const rows = await db
    .select({ id: tickets.id })
    .from(tickets)
    .where(and(eq(tickets.orgId, req.org.id), or(eq(tickets.reporterId, req.user.id), inArray(tickets.id, mine))));
  return new Set(rows.map((r) => r.id));
}
