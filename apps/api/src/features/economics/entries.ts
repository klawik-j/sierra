import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { costInput, revenueInput, type CostCategory, type CostDto, type CropCode, type RevenueDto, type RevenueKind, type YieldOutput, type YieldUnit } from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, costs, revenues } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { seasonQuery } from "../fieldwork/index.js";
import { assertContact, resolveTarget } from "./access.js";

type CostRow = typeof costs.$inferSelect;
type RevenueRow = typeof revenues.$inferSelect;

const entryDto = (r: CostRow | RevenueRow, fieldName: string | null) => ({
  id: r.id,
  date: r.date,
  season: r.season,
  description: r.description,
  fieldId: r.fieldId,
  fieldName,
  cropId: r.cropId,
  crop: r.crop as CropCode | null,
  cropName: r.cropName,
  counterparty: r.counterparty,
  contactId: r.contactId,
  documentNo: r.documentNo,
  netAmount: r.netAmount,
  vatRate: r.vatRate,
  grossAmount: r.grossAmount,
  notes: r.notes,
  createdBy: r.createdBy,
  createdAt: r.createdAt.toISOString(),
});

export async function costDtos(orgId: string, season?: number): Promise<CostDto[]> {
  const rows = await db
    .select({ row: costs, fieldName: assets.name })
    .from(costs)
    .leftJoin(assets, eq(assets.id, costs.fieldId))
    .where(and(eq(costs.orgId, orgId), season === undefined ? undefined : eq(costs.season, season)))
    .orderBy(desc(costs.date), desc(costs.createdAt));
  return rows.map(({ row, fieldName }) => ({ ...entryDto(row, fieldName), category: row.category as CostCategory }));
}

export async function revenueDtos(orgId: string, season?: number): Promise<RevenueDto[]> {
  const rows = await db
    .select({ row: revenues, fieldName: assets.name })
    .from(revenues)
    .leftJoin(assets, eq(assets.id, revenues.fieldId))
    .where(and(eq(revenues.orgId, orgId), season === undefined ? undefined : eq(revenues.season, season)))
    .orderBy(desc(revenues.date), desc(revenues.createdAt));
  return rows.map(({ row, fieldName }) => ({ ...entryDto(row, fieldName), kind: row.kind as RevenueKind, output: row.output as YieldOutput | null, quantity: row.quantity, unit: row.unit as YieldUnit | null }));
}

async function findCost(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(costs)
    .where(and(eq(costs.orgId, orgId), eq(costs.id, id)));
  if (!row) throw notFound("Cost");
  return row;
}

async function findRevenue(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(revenues)
    .where(and(eq(revenues.orgId, orgId), eq(revenues.id, id)));
  if (!row) throw notFound("Revenue");
  return row;
}

/** Checks the target and the contact; returns the values to store. */
async function prepare<B extends { fieldId: string | null; cropId: string | null; crop: string | null; cropName: string | null; season: number; contactId: string | null }>(orgId: string, body: B, before?: { fieldId: string | null; contactId: string | null }) {
  const target = await resolveTarget(orgId, body, before);
  if (body.contactId !== (before?.contactId ?? null)) await assertContact(orgId, body.contactId);
  return { ...body, ...target };
}

export async function entryRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /costs", async (req) => {
    requireCap(req, "economics.manage");
    return costDtos(req.org.id, seasonQuery(req.query.season));
  });

  orgRoute(app, "POST /costs", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const values = await prepare(orgId, costInput.parse(req.body));
    const id = randomUUID();
    await db.insert(costs).values({ id, orgId, ...values, createdBy: req.user.id });
    return { id };
  });

  orgRoute(app, "PUT /costs/:id", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const row = await findCost(orgId, req.params.id);
    const values = await prepare(orgId, costInput.parse(req.body), row);
    await db
      .update(costs)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(costs.orgId, orgId), eq(costs.id, row.id)));
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /costs/:id", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const row = await findCost(orgId, req.params.id);
    await db.delete(costs).where(and(eq(costs.orgId, orgId), eq(costs.id, row.id)));
    return { ok: true as const };
  });

  orgRoute(app, "GET /revenues", async (req) => {
    requireCap(req, "economics.manage");
    return revenueDtos(req.org.id, seasonQuery(req.query.season));
  });

  orgRoute(app, "POST /revenues", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const values = await prepare(orgId, revenueInput.parse(req.body));
    const id = randomUUID();
    await db.insert(revenues).values({ id, orgId, ...values, createdBy: req.user.id });
    return { id };
  });

  orgRoute(app, "PUT /revenues/:id", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const row = await findRevenue(orgId, req.params.id);
    const values = await prepare(orgId, revenueInput.parse(req.body), row);
    await db
      .update(revenues)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(revenues.orgId, orgId), eq(revenues.id, row.id)));
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /revenues/:id", async (req) => {
    requireCap(req, "economics.manage");
    const orgId = req.org.id;
    const row = await findRevenue(orgId, req.params.id);
    await db.delete(revenues).where(and(eq(revenues.orgId, orgId), eq(revenues.id, row.id)));
    return { ok: true as const };
  });
}
