import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, type SQL } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { lineAmounts, treatmentInput, treatmentStatuses, type ProductKind, type ProductUnit, type TreatmentDto, type TreatmentKind, type TreatmentStatus } from "@sierra/shared";
import { db, type Tx } from "../../db/client.js";
import { assets, products, treatmentMachines, treatmentProducts, treatments } from "../../db/schema.js";
import { logActivity } from "../../core/activity.js";
import { requireCap } from "../../core/context.js";
import { badRequest, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { assertProductIds } from "../products/index.js";
import { loadTicket } from "../tickets/index.js";
import { assertCanEdit, assertMachines, assertMember, cropFor, findField, seasonQuery } from "./access.js";

export async function treatmentDtos(orgId: string, where: SQL | undefined): Promise<TreatmentDto[]> {
  const rows = await db
    .select({ t: treatments, fieldName: assets.name })
    .from(treatments)
    .innerJoin(assets, eq(assets.id, treatments.fieldId))
    .where(and(eq(treatments.orgId, orgId), where))
    // The fields of a group were saved at one moment: by name, so they keep one order.
    .orderBy(desc(treatments.date), desc(treatments.startTime), desc(treatments.createdAt), asc(assets.name), asc(treatments.id));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.t.id);
  const [lines, machines] = await Promise.all([
    db
      .select({ line: treatmentProducts, name: products.name, kind: products.kind, unit: products.unit })
      .from(treatmentProducts)
      .innerJoin(products, eq(products.id, treatmentProducts.productId))
      .where(and(eq(treatmentProducts.orgId, orgId), inArray(treatmentProducts.treatmentId, ids)))
      .orderBy(asc(treatmentProducts.position)),
    db
      .select()
      .from(treatmentMachines)
      .where(and(eq(treatmentMachines.orgId, orgId), inArray(treatmentMachines.treatmentId, ids))),
  ]);
  return rows.map(({ t, fieldName }) => ({
    id: t.id,
    fieldId: t.fieldId,
    fieldName,
    cropId: t.cropId,
    season: t.season,
    kind: t.kind as TreatmentKind,
    status: t.status as TreatmentStatus,
    groupId: t.groupId,
    date: t.date,
    startTime: t.startTime,
    areaHa: t.areaHa,
    ticketId: t.ticketId,
    machineIds: machines.filter((m) => m.treatmentId === t.id).map((m) => m.assetId),
    performedBy: t.performedBy,
    reason: t.reason,
    bbch: t.bbch,
    waterLPerHa: t.waterLPerHa,
    notes: t.notes,
    products: lines
      .filter((l) => l.line.treatmentId === t.id)
      .map((l) => ({ productId: l.line.productId, productName: l.name, productKind: l.kind as ProductKind, unit: l.unit as ProductUnit, dose: l.line.dose, quantity: l.line.quantity })),
    createdBy: t.createdBy,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));
}

/** The history entry of a new treatment: planned work is not work done yet. */
export const addedAction = (status: TreatmentStatus) => (status === "planned" ? "treatmentPlanned" : "treatmentAdded");

/**
 * Checks what every record of a treatment shares: the right to plan, the ticket (the caller can see it), the machines,
 * who did it (an active member; the caller for done work, nobody yet for a plan) and the products (not archived).
 */
export async function prepareShared(req: FastifyRequest, body: { status: TreatmentStatus; ticketId: string | null; machineIds: string[]; performedBy: string | null }, productIds: string[]) {
  const orgId = req.org.id;
  if (body.status === "planned") requireCap(req, "fieldwork.plan");
  const ticket = body.ticketId ? await loadTicket(req, body.ticketId) : null;
  const machineIds = await assertMachines(orgId, body.machineIds);
  await assertMember(orgId, body.performedBy);
  await assertProductIds(orgId, productIds);
  return { ticket, machineIds, performedBy: body.performedBy ?? (body.status === "planned" ? null : req.user.id) };
}

/** Checks everything a treatment refers to and works out its season and product amounts. */
async function prepare(req: FastifyRequest, raw: unknown) {
  const orgId = req.org.id;
  const body = treatmentInput.parse(raw);
  const field = await findField(orgId, body.fieldId);
  const crop = await cropFor(orgId, field.id, body.cropId);
  const shared = await prepareShared(
    req,
    body,
    body.products.map((p) => p.productId),
  );
  const { kind, status, date, startTime, areaHa, ticketId, cropId, reason, bbch, waterLPerHa, notes } = body;
  return {
    field,
    ticket: shared.ticket,
    machineIds: shared.machineIds,
    values: { kind, status, date, startTime, areaHa, ticketId, cropId, reason, bbch, waterLPerHa, notes, fieldId: field.id, season: crop?.season ?? body.season, performedBy: shared.performedBy },
    lines: body.products.map((l, position) => ({ productId: l.productId, position, ...lineAmounts(l.dose, l.quantity, body.areaHa) })),
  };
}

export async function saveLinks(tx: Tx, orgId: string, treatmentId: string, data: { lines: { productId: string; position: number; dose: number; quantity: number }[]; machineIds: string[] }) {
  await tx.delete(treatmentProducts).where(and(eq(treatmentProducts.orgId, orgId), eq(treatmentProducts.treatmentId, treatmentId)));
  await tx.delete(treatmentMachines).where(and(eq(treatmentMachines.orgId, orgId), eq(treatmentMachines.treatmentId, treatmentId)));
  if (data.lines.length) await tx.insert(treatmentProducts).values(data.lines.map((l) => ({ id: randomUUID(), orgId, treatmentId, ...l })));
  if (data.machineIds.length) await tx.insert(treatmentMachines).values(data.machineIds.map((assetId) => ({ orgId, treatmentId, assetId })));
}

export async function findTreatment(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(treatments)
    .where(and(eq(treatments.orgId, orgId), eq(treatments.id, id)));
  if (!row) throw notFound("Treatment");
  return row;
}

export async function treatmentRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /treatments", async (req) => {
    const season = seasonQuery(req.query.season);
    const { fieldId, ticketId, status, groupId } = req.query;
    if (status && !(treatmentStatuses as readonly string[]).includes(status)) throw badRequest("validation", "status: planned or done is expected");
    return treatmentDtos(
      req.org.id,
      and(
        season === undefined ? undefined : eq(treatments.season, season),
        fieldId ? eq(treatments.fieldId, fieldId) : undefined,
        ticketId ? eq(treatments.ticketId, ticketId) : undefined,
        status ? eq(treatments.status, status) : undefined,
        groupId ? eq(treatments.groupId, groupId) : undefined,
      ),
    );
  });

  orgRoute(app, "POST /treatments", async (req) => {
    requireCap(req, "fieldwork.record");
    const orgId = req.org.id;
    const data = await prepare(req, req.body);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(treatments).values({ id, orgId, ...data.values, createdBy: req.user.id });
      await saveLinks(tx, orgId, id, data);
      const entry = { orgId, actorId: req.user.id, action: addedAction(data.values.status), data: { kind: data.values.kind, date: data.values.date, field: data.field.name } };
      await logActivity(tx, { ...entry, entityType: "asset", entityId: data.field.id, entityLabel: data.field.name });
      if (data.ticket) await logActivity(tx, { ...entry, entityType: "ticket", entityId: data.ticket.row.id, entityLabel: data.ticket.label });
    });
    return { id };
  });

  orgRoute(app, "PUT /treatments/:id", async (req) => {
    const orgId = req.org.id;
    const row = await findTreatment(orgId, req.params.id);
    assertCanEdit(req, row.createdBy);
    const data = await prepare(req, req.body);
    await db.transaction(async (tx) => {
      await tx
        .update(treatments)
        .set({ ...data.values, updatedAt: new Date() })
        .where(and(eq(treatments.orgId, orgId), eq(treatments.id, row.id)));
      await saveLinks(tx, orgId, row.id, data);
      if (row.status === "planned" && data.values.status === "done")
        await logActivity(tx, { orgId, entityType: "asset", entityId: data.field.id, entityLabel: data.field.name, actorId: req.user.id, action: "treatmentDone", data: { kind: data.values.kind, date: data.values.date } });
    });
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /treatments/:id", async (req) => {
    const orgId = req.org.id;
    const row = await findTreatment(orgId, req.params.id);
    assertCanEdit(req, row.createdBy);
    const [field] = await db.select({ name: assets.name }).from(assets).where(eq(assets.id, row.fieldId));
    await db.transaction(async (tx) => {
      await tx.delete(treatments).where(and(eq(treatments.orgId, orgId), eq(treatments.id, row.id)));
      await logActivity(tx, { orgId, entityType: "asset", entityId: row.fieldId, entityLabel: field?.name ?? "", actorId: req.user.id, action: "treatmentRemoved", data: { kind: row.kind, date: row.date } });
    });
    return { ok: true as const };
  });
}
