import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { lineAmounts, spreadLine, treatmentBatchInput, treatmentCompleteInput, treatmentTicketInput } from "@sierra/shared";
import { db, type Tx } from "../../db/client.js";
import { assets, tickets, treatmentProducts, treatments } from "../../db/schema.js";
import { logActivity } from "../../core/activity.js";
import { pickPresent, requireCap } from "../../core/context.js";
import { badRequest, HttpError, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { assertProductIds } from "../products/index.js";
import { createTicket } from "../tickets/index.js";
import { assertCanEdit, assertMember, cropFor, findField } from "./access.js";
import { addedAction, prepareShared, saveLinks } from "./treatments.js";

type Line = { productId: string; position: number; dose: number; quantity: number };
type Row = typeof treatments.$inferSelect;

/**
 * One form, several fields: checks every field (live, of the farm), its crop (on that field) and what they share, and
 * works out each field's record. Shared lines go on every field that does not bring amounts of its own: a dose applies
 * to each, a total is spread by area (`spreadLine`).
 */
async function prepareBatch(req: FastifyRequest, raw: unknown) {
  const orgId = req.org.id;
  const body = treatmentBatchInput.parse(raw);
  const shared = await prepareShared(req, body, [...body.products, ...body.fields.flatMap((f) => f.products ?? [])].map((p) => p.productId));
  const targets = [];
  for (const input of body.fields) {
    const field = await findField(orgId, input.fieldId);
    const crop = await cropFor(orgId, field.id, input.cropId);
    targets.push({ input, field, season: crop?.season ?? input.season });
  }
  const sharing = targets.filter((t) => !t.input.products);
  const spread = body.products.map((l) => spreadLine(l.dose, l.quantity, sharing.map((t) => t.input.areaHa)));
  const { kind, status, date, startTime, ticketId, reason, bbch, waterLPerHa, notes } = body;
  const records = targets.map((t) => {
    const lines: Line[] = t.input.products
      ? t.input.products.map((l, position) => ({ productId: l.productId, position, ...lineAmounts(l.dose, l.quantity, t.input.areaHa) }))
      : body.products.map((l, position) => ({ productId: l.productId, position, ...spread[position]![sharing.indexOf(t)]! }));
    const values = { kind, status, date, startTime, ticketId, reason, bbch, waterLPerHa, notes, performedBy: shared.performedBy, fieldId: t.field.id, cropId: t.input.cropId, season: t.season, areaHa: t.input.areaHa };
    return { id: t.input.id, field: t.field, lines, values };
  });
  return { ticket: shared.ticket, machineIds: shared.machineIds, records, kind, status, date };
}

type Batch = Awaited<ReturnType<typeof prepareBatch>>;

/** Records of a group, with their fields' names (deleted fields included); 404 when the farm has no such group. */
async function groupRows(orgId: string, groupId: string) {
  const rows = await db
    .select({ t: treatments, fieldName: assets.name })
    .from(treatments)
    .innerJoin(assets, eq(assets.id, treatments.fieldId))
    .where(and(eq(treatments.orgId, orgId), eq(treatments.groupId, groupId)));
  if (!rows.length) throw notFound("Treatment");
  return rows;
}

/** Treatments of the farm by id, every one of them, else 404. */
async function rowsByIds(orgId: string, ids: string[]) {
  const rows = await db
    .select({ t: treatments, fieldName: assets.name })
    .from(treatments)
    .innerJoin(assets, eq(assets.id, treatments.fieldId))
    .where(and(eq(treatments.orgId, orgId), inArray(treatments.id, ids)));
  if (rows.length !== new Set(ids).size) throw notFound("Treatment");
  return ids.map((id) => rows.find((r) => r.t.id === id)!);
}

const assertPlanned = (rows: { t: Row }[]) => {
  if (rows.some((r) => r.t.status !== "planned")) throw new HttpError(409, "treatment_done", "The treatment is already done");
};

/** One entry on the ticket for a whole batch, so its history does not repeat itself once per field. */
async function logOnTicket(tx: Tx, req: FastifyRequest, ticket: { row: { id: string }; label: string } | null, action: string, data: Record<string, unknown>) {
  if (ticket) await logActivity(tx, { orgId: req.org.id, entityType: "ticket", entityId: ticket.row.id, entityLabel: ticket.label, actorId: req.user.id, action, data });
}

async function insertRecord(tx: Tx, req: FastifyRequest, data: Batch, record: Batch["records"][number], groupId: string | null) {
  const orgId = req.org.id;
  const id = randomUUID();
  await tx.insert(treatments).values({ id, orgId, groupId, ...record.values, createdBy: req.user.id });
  await saveLinks(tx, orgId, id, { lines: record.lines, machineIds: data.machineIds });
  await logActivity(tx, { orgId, entityType: "asset", entityId: record.field.id, entityLabel: record.field.name, actorId: req.user.id, action: addedAction(data.status), data: { kind: data.kind, date: data.date, field: record.field.name } });
  return id;
}

export async function treatmentGroupRoutes(app: FastifyInstance) {
  orgRoute(app, "POST /treatments/batch", async (req) => {
    requireCap(req, "fieldwork.record");
    const data = await prepareBatch(req, req.body);
    if (data.records.some((r) => r.id)) throw badRequest("validation", "fields.id: only when editing a group");
    const groupId = data.records.length > 1 ? randomUUID() : null;
    const ids = await db.transaction(async (tx) => {
      const ids: string[] = [];
      for (const record of data.records) ids.push(await insertRecord(tx, req, data, record, groupId));
      await logOnTicket(tx, req, data.ticket, addedAction(data.status), { kind: data.kind, date: data.date, fields: data.records.length });
      return ids;
    });
    return { groupId, ids };
  });

  orgRoute(app, "PUT /treatments/group/:groupId", async (req) => {
    const orgId = req.org.id;
    const rows = await groupRows(orgId, req.params.groupId);
    for (const r of rows) assertCanEdit(req, r.t.createdBy);
    const data = await prepareBatch(req, req.body);
    const known = new Map(rows.map((r) => [r.t.id, r]));
    if (data.records.some((r) => r.id && !known.has(r.id))) throw notFound("Treatment");
    const kept = new Set(data.records.flatMap((r) => (r.id ? [r.id] : [])));
    await db.transaction(async (tx) => {
      for (const record of data.records) {
        const before = record.id ? known.get(record.id)! : null;
        if (!before) {
          await insertRecord(tx, req, data, record, req.params.groupId);
          continue;
        }
        await tx
          .update(treatments)
          .set({ ...record.values, updatedAt: new Date() })
          .where(and(eq(treatments.orgId, orgId), eq(treatments.id, before.t.id)));
        await saveLinks(tx, orgId, before.t.id, { lines: record.lines, machineIds: data.machineIds });
        if (before.t.status === "planned" && data.status === "done")
          await logActivity(tx, { orgId, entityType: "asset", entityId: record.field.id, entityLabel: record.field.name, actorId: req.user.id, action: "treatmentDone", data: { kind: data.kind, date: data.date } });
      }
      for (const r of rows.filter((r) => !kept.has(r.t.id))) {
        await tx.delete(treatments).where(and(eq(treatments.orgId, orgId), eq(treatments.id, r.t.id)));
        await logActivity(tx, { orgId, entityType: "asset", entityId: r.t.fieldId, entityLabel: r.fieldName, actorId: req.user.id, action: "treatmentRemoved", data: { kind: r.t.kind, date: r.t.date } });
      }
    });
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /treatments/group/:groupId", async (req) => {
    const orgId = req.org.id;
    const rows = await groupRows(orgId, req.params.groupId);
    for (const r of rows) assertCanEdit(req, r.t.createdBy);
    await db.transaction(async (tx) => {
      await tx.delete(treatments).where(and(eq(treatments.orgId, orgId), eq(treatments.groupId, req.params.groupId)));
      for (const r of rows) await logActivity(tx, { orgId, entityType: "asset", entityId: r.t.fieldId, entityLabel: r.fieldName, actorId: req.user.id, action: "treatmentRemoved", data: { kind: r.t.kind, date: r.t.date } });
    });
    return { ok: true as const };
  });

  orgRoute(app, "POST /treatments/complete", async (req) => {
    requireCap(req, "fieldwork.record");
    const orgId = req.org.id;
    const body = treatmentCompleteInput.parse(req.body);
    const sent = pickPresent(body, req.body);
    const rows = await rowsByIds(orgId, body.ids);
    assertPlanned(rows);
    const areaOf = new Map(body.areas.map((a) => [a.id, a.areaHa]));
    if ([...areaOf.keys()].some((id) => !body.ids.includes(id))) throw notFound("Treatment");
    const performedBy = body.performedBy ?? req.user.id;
    await assertMember(orgId, performedBy);
    if (body.products)
      await assertProductIds(
        orgId,
        body.products.map((p) => p.productId),
      );
    const own = await db
      .select()
      .from(treatmentProducts)
      .where(and(eq(treatmentProducts.orgId, orgId), inArray(treatmentProducts.treatmentId, body.ids)))
      .orderBy(asc(treatmentProducts.position));
    const areas = rows.map((r) => areaOf.get(r.t.id) ?? r.t.areaHa);
    const spread = body.products?.map((l) => spreadLine(l.dose, l.quantity, areas));
    const ticketIds = [...new Set(rows.flatMap((r) => (r.t.ticketId ? [r.t.ticketId] : [])))];
    const linked = ticketIds.length
      ? await db
          .select()
          .from(tickets)
          .where(and(eq(tickets.orgId, orgId), inArray(tickets.id, ticketIds), isNull(tickets.deletedAt)))
      : [];
    const optional = Object.fromEntries((["startTime", "reason", "bbch", "waterLPerHa"] as const).filter((k) => k in sent).map((k) => [k, body[k]]));

    await db.transaction(async (tx) => {
      for (const [i, r] of rows.entries()) {
        const areaHa = areas[i]!;
        await tx
          .update(treatments)
          .set({ ...optional, status: "done", date: body.date, performedBy, areaHa, updatedAt: new Date() })
          .where(and(eq(treatments.orgId, orgId), eq(treatments.id, r.t.id)));
        // Replaced by the lines sent; else the record's own lines, their totals following the dose when the area changed.
        const lines = spread
          ? body.products!.map((l, position) => ({ productId: l.productId, position, ...spread[position]![i]! }))
          : areaHa !== r.t.areaHa
            ? own.filter((l) => l.treatmentId === r.t.id).map((l) => ({ productId: l.productId, position: l.position, ...lineAmounts(l.dose, null, areaHa) }))
            : null;
        if (lines) {
          await tx.delete(treatmentProducts).where(and(eq(treatmentProducts.orgId, orgId), eq(treatmentProducts.treatmentId, r.t.id)));
          if (lines.length) await tx.insert(treatmentProducts).values(lines.map((l) => ({ id: randomUUID(), orgId, treatmentId: r.t.id, ...l })));
        }
        await logActivity(tx, { orgId, entityType: "asset", entityId: r.t.fieldId, entityLabel: r.fieldName, actorId: req.user.id, action: "treatmentDone", data: { kind: r.t.kind, date: body.date } });
      }
      for (const ticket of linked) {
        const label = `${req.org.ticketPrefix}-${ticket.number} ${ticket.title}`;
        const done = rows.filter((r) => r.t.ticketId === ticket.id);
        await logOnTicket(tx, req, { row: ticket, label }, "treatmentDone", { kind: done[0]!.t.kind, date: body.date, fields: done.length });
      }
    });
    return { ok: true as const };
  });

  orgRoute(app, "POST /treatments/ticket", async (req) => {
    requireCap(req, "fieldwork.plan");
    const orgId = req.org.id;
    const body = treatmentTicketInput.parse(req.body);
    const rows = await rowsByIds(orgId, body.treatmentIds);
    assertPlanned(rows);
    for (const r of rows) assertCanEdit(req, r.t.createdBy);
    const ticketIds = [...new Set(rows.flatMap((r) => (r.t.ticketId ? [r.t.ticketId] : [])))];
    if (ticketIds.length) {
      const live = await db
        .select({ id: tickets.id })
        .from(tickets)
        .where(and(eq(tickets.orgId, orgId), inArray(tickets.id, ticketIds), isNull(tickets.deletedAt)));
      if (live.length) throw new HttpError(409, "treatment_has_ticket", "The treatment already has a ticket");
    }
    // The ticket names the fields, so it shows the treatments and whoever works on it sees where to go.
    const fieldIds = [...new Set(rows.map((r) => r.t.fieldId))];
    const live = await db
      .select({ id: assets.id })
      .from(assets)
      .where(and(eq(assets.orgId, orgId), inArray(assets.id, fieldIds), isNull(assets.deletedAt)));
    const raw = (req.body as { ticket: Record<string, unknown> }).ticket;
    const assetIds = [...new Set([...body.ticket.assetIds, ...live.map((a) => a.id)])];
    return createTicket(req, { ...raw, assetIds }, async (tx, ticketId) => {
      await tx
        .update(treatments)
        .set({ ticketId, updatedAt: new Date() })
        .where(and(eq(treatments.orgId, orgId), inArray(treatments.id, body.treatmentIds)));
    });
  });
}
