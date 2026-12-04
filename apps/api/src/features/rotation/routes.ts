import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { plannedYieldInput, rotationCopyInput, rotationFillInput } from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, crops } from "../../db/schema.js";
import { requireCap } from "../../core/context.js";
import { notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { insertCrop } from "../fieldwork/index.js";

/** The farm's live fields among `ids`; any other id (another farm's, a machine, a deleted field) is 404. */
async function liveFields(orgId: string, ids: readonly string[]) {
  const wanted = [...new Set(ids)];
  const rows = await db
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.orgId, orgId), inArray(assets.id, wanted), eq(assets.kind, "field"), isNull(assets.deletedAt)));
  if (rows.length !== wanted.length) throw notFound("Field");
  return wanted;
}

/** Changes to many crops at once: the rotation grid's fill, copy to another season and one planned yield for a crop. */
export async function rotationRoutes(app: FastifyInstance) {
  orgRoute(app, "POST /rotation/fill", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const body = rotationFillInput.parse(req.body);
    const fieldIds = await liveFields(orgId, body.fieldIds);
    let created = 0;
    let updated = 0;
    await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(crops)
        .where(and(eq(crops.orgId, orgId), eq(crops.season, body.season), eq(crops.role, body.role), inArray(crops.fieldId, fieldIds)))
        .orderBy(asc(crops.createdAt));
      for (const fieldId of fieldIds) {
        const own = existing.find((c) => c.fieldId === fieldId);
        if (own) {
          const same = own.crop === body.crop && (own.name ?? null) === body.name;
          const plan = body.plannedYield !== null || !same ? { plannedYield: body.plannedYield, plannedUnit: body.plannedUnit } : {};
          await tx
            .update(crops)
            .set({ crop: body.crop, name: body.name, variety: body.variety, ...plan, updatedAt: new Date() })
            .where(and(eq(crops.orgId, orgId), eq(crops.id, own.id)));
          updated++;
        } else {
          await insertCrop(tx, orgId, { fieldId, season: body.season, crop: body.crop, name: body.name, variety: body.variety, role: body.role, plannedYield: body.plannedYield, plannedUnit: body.plannedUnit });
          created++;
        }
      }
    });
    return { created, updated };
  });

  orgRoute(app, "POST /rotation/copy", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const body = rotationCopyInput.parse(req.body);
    const only = body.fieldIds ? await liveFields(orgId, body.fieldIds) : null;
    const live = and(eq(crops.orgId, orgId), only ? inArray(crops.fieldId, only) : undefined, isNull(assets.deletedAt));
    const read = (season: number) =>
      db
        .select({ crop: crops })
        .from(crops)
        .innerJoin(assets, eq(assets.id, crops.fieldId))
        .where(and(live, eq(crops.season, season)))
        .orderBy(asc(crops.createdAt));
    const [source, target] = await Promise.all([read(body.from), read(body.to)]);
    const taken = new Set(target.map((r) => r.crop.fieldId));
    const fields = new Set<string>();
    const skipped = new Set<string>();
    let created = 0;
    await db.transaction(async (tx) => {
      for (const { crop: c } of source) {
        if (taken.has(c.fieldId)) {
          skipped.add(c.fieldId);
          continue;
        }
        await insertCrop(tx, orgId, { fieldId: c.fieldId, season: body.to, crop: c.crop, name: c.name, variety: c.variety, role: c.role, areaHa: c.areaHa, plannedYield: c.plannedYield, plannedUnit: c.plannedUnit });
        fields.add(c.fieldId);
        created++;
      }
    });
    return { created, fields: fields.size, skipped: skipped.size };
  });

  orgRoute(app, "PUT /rotation/planned-yield", async (req) => {
    requireCap(req, "fieldwork.manage");
    const orgId = req.org.id;
    const body = plannedYieldInput.parse(req.body);
    const rows = await db
      .select({ id: crops.id, name: crops.name })
      .from(crops)
      .where(and(eq(crops.orgId, orgId), eq(crops.season, body.season), eq(crops.crop, body.crop)));
    const ids = rows.filter((r) => body.crop !== "other" || (r.name ?? "").trim().toLowerCase() === (body.name ?? "").trim().toLowerCase()).map((r) => r.id);
    if (ids.length) {
      await db
        .update(crops)
        .set({ plannedYield: body.plannedYield, plannedUnit: body.plannedUnit, updatedAt: new Date() })
        .where(and(eq(crops.orgId, orgId), inArray(crops.id, ids)));
    }
    return { updated: ids.length };
  });
}
