import { randomUUID } from "node:crypto";
import { and, asc, count, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { cropEppoCodes, cropInput, cropUpdate, type CropCode, type CropDto, type CropRole } from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, costs, crops, revenues, treatments, yields } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { HttpError, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { findField, seasonQuery } from "./access.js";

const recordCount = sql<number>`(select count(*) from ${treatments} where ${treatments.cropId} = ${crops.id}) + (select count(*) from ${yields} where ${yields.cropId} = ${crops.id})`.mapWith(Number);

async function findCrop(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(crops)
    .where(and(eq(crops.orgId, orgId), eq(crops.id, id)));
  if (!row) throw notFound("Crop");
  return row;
}

/** Crops of the farm matching `where`, by season, field name and age, with their field's name (a deleted field's too). */
export async function cropDtos(orgId: string, where: SQL | undefined): Promise<CropDto[]> {
  const rows = await db
    .select({ crop: crops, fieldName: assets.name, recordCount })
    .from(crops)
    .innerJoin(assets, eq(assets.id, crops.fieldId))
    .where(and(eq(crops.orgId, orgId), where))
    .orderBy(asc(crops.season), asc(assets.name), asc(crops.createdAt));
  return rows.map(
    ({ crop: c, fieldName, recordCount: n }): CropDto => ({
      id: c.id,
      fieldId: c.fieldId,
      fieldName,
      season: c.season,
      crop: c.crop as CropCode,
      eppoCode: cropEppoCodes[c.crop as CropCode] ?? null,
      name: c.name,
      variety: c.variety,
      role: c.role as CropRole,
      areaHa: c.areaHa,
      notes: c.notes,
      recordCount: n,
      createdAt: c.createdAt.toISOString(),
    }),
  );
}

export async function cropRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /crops", async (req) => {
    const season = seasonQuery(req.query.season);
    return cropDtos(req.org.id, and(season === undefined ? undefined : eq(crops.season, season), req.query.fieldId ? eq(crops.fieldId, req.query.fieldId) : undefined));
  });

  orgRoute(app, "POST /crops", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const body = cropInput.parse(req.body);
    const field = await findField(orgId, body.fieldId);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      const [{ n }] = await tx
        .select({ n: count() })
        .from(crops)
        .where(and(eq(crops.orgId, orgId), eq(crops.fieldId, field.id), eq(crops.season, body.season)));
      await tx.insert(crops).values({ id, orgId, ...body, fieldId: field.id });
      // Work recorded before the crop was set belongs to it when it is the season's only crop.
      if (n === 0) {
        const orphans = and(eq(treatments.orgId, orgId), eq(treatments.fieldId, field.id), eq(treatments.season, body.season), isNull(treatments.cropId));
        await tx.update(treatments).set({ cropId: id }).where(orphans);
        await tx
          .update(yields)
          .set({ cropId: id })
          .where(and(eq(yields.orgId, orgId), eq(yields.fieldId, field.id), eq(yields.season, body.season), isNull(yields.cropId)));
        for (const t of [costs, revenues]) await tx.update(t).set({ cropId: id }).where(and(eq(t.orgId, orgId), eq(t.fieldId, field.id), eq(t.season, body.season), isNull(t.cropId)));
      }
    });
    return { id };
  });

  orgRoute(app, "PUT /crops/:id", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const row = await findCrop(orgId, req.params.id);
    const body = cropUpdate.parse(req.body);
    await db.transaction(async (tx) => {
      await tx
        .update(crops)
        .set({ ...body, updatedAt: new Date() })
        .where(and(eq(crops.orgId, orgId), eq(crops.id, row.id)));
      // Records follow their crop into a corrected season.
      if (body.season !== row.season) {
        await tx
          .update(treatments)
          .set({ season: body.season })
          .where(and(eq(treatments.orgId, orgId), eq(treatments.cropId, row.id)));
        await tx
          .update(yields)
          .set({ season: body.season })
          .where(and(eq(yields.orgId, orgId), eq(yields.cropId, row.id)));
        for (const t of [costs, revenues]) await tx.update(t).set({ season: body.season }).where(and(eq(t.orgId, orgId), eq(t.cropId, row.id)));
      }
    });
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /crops/:id", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const row = await findCrop(orgId, req.params.id);
    const [[t], [y]] = await Promise.all([
      db.select({ n: count() }).from(treatments).where(and(eq(treatments.orgId, orgId), eq(treatments.cropId, row.id))),
      db.select({ n: count() }).from(yields).where(and(eq(yields.orgId, orgId), eq(yields.cropId, row.id))),
    ]);
    const n = t!.n + y!.n;
    // Treatments and yields are kept for years; a crop that has them can be corrected but not removed.
    if (n > 0) throw new HttpError(409, "crop_in_use", "Treatments or yields are recorded for this crop");
    await db.delete(crops).where(and(eq(crops.orgId, orgId), eq(crops.id, row.id)));
    return { ok: true as const };
  });
}
