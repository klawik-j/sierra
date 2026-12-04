import { randomUUID } from "node:crypto";
import { and, desc, eq, type SQL } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { yieldInput, type YieldDto, type YieldOutput, type YieldUnit } from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, yields } from "../../db/schema.js";
import { logActivity } from "../../core/activity.js";
import { requireCap } from "../../core/context.js";
import { notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { loadTicket } from "../tickets/index.js";
import { assertCanEdit, cropFor, findField, seasonQuery } from "./access.js";

async function prepare(req: FastifyRequest, raw: unknown) {
  const orgId = req.org.id;
  const body = yieldInput.parse(raw);
  const field = await findField(orgId, body.fieldId);
  const crop = await cropFor(orgId, field.id, body.cropId);
  if (body.ticketId) await loadTicket(req, body.ticketId);
  return { field, values: { ...body, fieldId: field.id, season: crop?.season ?? body.season } };
}

async function findYield(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(yields)
    .where(and(eq(yields.orgId, orgId), eq(yields.id, id)));
  if (!row) throw notFound("Yield");
  return row;
}

/** Yields of the farm matching `where`, newest season and day first, with their field's name (a deleted field's too). */
export async function yieldDtos(orgId: string, where: SQL | undefined): Promise<YieldDto[]> {
  const rows = await db
    .select({ y: yields, fieldName: assets.name })
    .from(yields)
    .innerJoin(assets, eq(assets.id, yields.fieldId))
    .where(and(eq(yields.orgId, orgId), where))
    .orderBy(desc(yields.season), desc(yields.date), desc(yields.createdAt));
  return rows.map(
    ({ y, fieldName }): YieldDto => ({
      id: y.id,
      fieldId: y.fieldId,
      fieldName,
      cropId: y.cropId,
      season: y.season,
      date: y.date,
      areaHa: y.areaHa,
      quantity: y.quantity,
      unit: y.unit as YieldUnit,
      output: y.output as YieldOutput,
      moisturePct: y.moisturePct,
      ticketId: y.ticketId,
      notes: y.notes,
      createdBy: y.createdBy,
      createdAt: y.createdAt.toISOString(),
    }),
  );
}

export async function yieldRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /yields", async (req) => {
    const season = seasonQuery(req.query.season);
    return yieldDtos(req.org.id, and(season === undefined ? undefined : eq(yields.season, season), req.query.fieldId ? eq(yields.fieldId, req.query.fieldId) : undefined));
  });

  orgRoute(app, "POST /yields", async (req) => {
    requireCap(req, "fieldwork.record");
    const orgId = req.org.id;
    const { field, values } = await prepare(req, req.body);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(yields).values({ id, orgId, ...values, createdBy: req.user.id });
      await logActivity(tx, { orgId, entityType: "asset", entityId: field.id, entityLabel: field.name, actorId: req.user.id, action: "yieldAdded", data: { quantity: values.quantity, unit: values.unit, season: values.season } });
    });
    return { id };
  });

  orgRoute(app, "PUT /yields/:id", async (req) => {
    const orgId = req.org.id;
    const row = await findYield(orgId, req.params.id);
    assertCanEdit(req, row.createdBy);
    const { values } = await prepare(req, req.body);
    await db
      .update(yields)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(yields.orgId, orgId), eq(yields.id, row.id)));
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /yields/:id", async (req) => {
    const orgId = req.org.id;
    const row = await findYield(orgId, req.params.id);
    assertCanEdit(req, row.createdBy);
    await db.delete(yields).where(and(eq(yields.orgId, orgId), eq(yields.id, row.id)));
    return { ok: true as const };
  });
}
