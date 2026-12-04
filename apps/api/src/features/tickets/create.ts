import { randomUUID } from "node:crypto";
import type { FastifyRequest } from "fastify";
import { ticketCreateInput } from "@sierra/shared";
import { db, type Tx } from "../../db/client.js";
import { checklistItems, ticketAssets, ticketAssignees, ticketContacts, tickets } from "../../db/schema.js";
import { logActivity, notify } from "../../core/activity.js";
import { allowed, requireCap } from "../../core/context.js";
import { forbidden } from "../../core/errors.js";
import { assertAssetIds } from "../assets/index.js";
import { assertContactIds } from "../contacts/index.js";
import { nextTicketNumber } from "./numbering.js";
import { assertCategory, assertMembers } from "./refs.js";

/**
 * Creates a ticket from a `ticketCreateInput` body, with every check `POST /tickets` makes. `alongside` runs in the
 * same transaction once the ticket exists, for a feature that links its own records to the new ticket.
 */
export async function createTicket(req: FastifyRequest, raw: unknown, alongside?: (tx: Tx, ticketId: string) => Promise<void>) {
  requireCap(req, "tickets.create");
  const orgId = req.org.id;
  const actorId = req.user.id;
  const { assigneeIds, assetIds, contactIds, checklist, ...fields } = ticketCreateInput.parse(raw);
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
    if (alongside) await alongside(tx, id);
    return next;
  });
  return { id, key: `${req.org.ticketPrefix}-${number}` };
}
