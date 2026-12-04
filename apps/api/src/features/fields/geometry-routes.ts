import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  areaM2,
  areasConnected,
  assetInput,
  bufferLine,
  excludedAreaHa,
  exclusionInput,
  fieldBoundaryInput,
  fieldMergeInput,
  fieldSplitInput,
  GeometryError,
  geometryProblem,
  intersectAreas,
  splitArea,
  tidyGeometry,
  unionAreas,
  type AreaGeometry,
} from "@sierra/shared";
import { db, type Tx } from "../../db/client.js";
import { assets, crops, fieldExclusions, fieldParcels, parcels } from "../../db/schema.js";
import { logActivity } from "../../core/activity.js";
import { requireCap } from "../../core/context.js";
import { badRequest, HttpError, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { insertCrop } from "../fieldwork/index.js";
import { findField } from "./access.js";
import { currentSeason } from "./history.js";
import { detachParcel, fieldDtos, freezeFields, resetBoundary, saveAreaAtDeletion, setBoundary } from "./land.js";

const MAX_EXCLUSIONS_PER_FIELD = 100;
/** Less than this of a parcel inside a piece is an edge touching it, not land on it. */
const PARCEL_OVERLAP_M2 = 1;

/** A shape the user sent or the server made, tidied and checked; 400 with the reason when it may not be saved. */
function checked(shape: AreaGeometry | null, kind: "field" | "exclusion") {
  if (!shape) throw badRequest("boundary_too_small", "The shape has no area");
  const problem = geometryProblem(shape, kind);
  if (problem) throw badRequest(problem, `The shape cannot be saved: ${problem}`);
  return shape;
}

function geometryFailure(err: unknown): never {
  if (err instanceof GeometryError) throw badRequest(err.code, `The shape cannot be made: ${err.code}`);
  throw err;
}

async function landOf(orgId: string, fieldId: string) {
  const [land] = await fieldDtos(orgId, fieldId);
  if (!land?.boundary) throw badRequest("field_no_boundary", "The field has no outline yet");
  return { ...land, boundary: land.boundary };
}

/** The strip or the drawn area of an exclusion, checked to lie on the field. */
function exclusionShape(body: ReturnType<typeof exclusionInput.parse>, boundary: AreaGeometry) {
  let shape: AreaGeometry | null;
  try {
    shape = body.kind === "buffer" ? bufferLine(body.line!, body.widthM!) : tidyGeometry(body.geometry!);
  } catch (err) {
    geometryFailure(err);
  }
  const geometry = checked(shape, "exclusion");
  if (excludedAreaHa(boundary, [geometry]) <= 0) throw badRequest("exclusion_outside", "The area does not lie on the field");
  return geometry;
}

const shrink = (areaHa: number | null, share: number) => (areaHa === null ? null : Math.round(areaHa * share * 1e4) / 1e4);

/** The field's crops of this season and later, which its pieces carry on with. */
const cropsAhead = (tx: Tx, orgId: string, fieldId: string) =>
  tx
    .select()
    .from(crops)
    .where(and(eq(crops.orgId, orgId), eq(crops.fieldId, fieldId), gte(crops.season, currentSeason())));

/** Drawing and editing a field's outline, splitting and merging fields, and the areas of a field that are not treated. */
export async function geometryRoutes(app: FastifyInstance) {
  orgRoute(app, "PUT /fields/:id/boundary", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const boundary = checked(tidyGeometry(fieldBoundaryInput.parse(req.body).boundary), "field");
    await db.transaction(async (tx) => {
      await freezeFields(tx, orgId, [field.id]);
      await setBoundary(tx, orgId, field.id, boundary, "manual");
      await logActivity(tx, { orgId, entityType: "asset", entityId: field.id, entityLabel: field.name, actorId: req.user.id, action: "boundaryDrawn", data: { areaHa: Math.round(areaM2(boundary)) / 1e4 } });
    });
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /fields/:id/boundary", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const [linked] = await db
      .select({ id: fieldParcels.parcelId })
      .from(fieldParcels)
      .where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.fieldId, field.id)))
      .limit(1);
    if (!linked) throw badRequest("no_parcels", "The field has no parcels to take the outline from");
    await db.transaction(async (tx) => {
      await freezeFields(tx, orgId, [field.id]);
      await resetBoundary(tx, orgId, field.id);
      await logActivity(tx, { orgId, entityType: "asset", entityId: field.id, entityLabel: field.name, actorId: req.user.id, action: "boundaryReset" });
    });
    return { ok: true as const };
  });

  orgRoute(app, "POST /fields/:id/split", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const body = fieldSplitInput.parse(req.body);
    const land = await landOf(orgId, field.id);
    let pieces: AreaGeometry[];
    try {
      pieces = splitArea(land.boundary, body.line);
    } catch (err) {
      geometryFailure(err);
    }
    // The pieces are named in the order the screen showed them; another order means the outline changed meanwhile.
    if (body.names.length !== pieces.length) throw new HttpError(409, "split_changed", `The line cuts the field into ${pieces.length} pieces`);
    if (body.keep >= pieces.length) throw badRequest("validation", "keep: no such piece");
    const total = pieces.reduce((sum, p) => sum + areaM2(p), 0);
    const [onField, cuts] = await Promise.all([
      db
        .select({ id: parcels.id, geometry: parcels.geometry })
        .from(fieldParcels)
        .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
        .where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.fieldId, field.id))),
      db
        .select()
        .from(fieldExclusions)
        .where(and(eq(fieldExclusions.orgId, orgId), eq(fieldExclusions.fieldId, field.id))),
    ]);
    const overlaps = (a: AreaGeometry, b: AreaGeometry) => {
      const common = intersectAreas(a, b);
      return !!common && areaM2(common) >= PARCEL_OVERLAP_M2;
    };
    const ids = pieces.map((_, i) => (i === body.keep ? field.id : randomUUID()));
    await db.transaction(async (tx) => {
      await freezeFields(tx, orgId, [field.id]);
      const ahead = await cropsAhead(tx, orgId, field.id);
      for (const [i, piece] of pieces.entries()) {
        const id = ids[i]!;
        const share = areaM2(piece) / total;
        if (id !== field.id) {
          const values = assetInput.parse({ kind: "field", name: body.names[i], type: field.type, parentId: field.parentId, details: {} });
          await tx.insert(assets).values({ id, orgId, ...values });
          await logActivity(tx, { orgId, entityType: "asset", entityId: id, entityLabel: values.name, actorId: req.user.id, action: "splitFrom", data: { name: field.name } });
          // Copies of the crops ahead; an area set by hand shrinks with the piece.
          for (const c of ahead) {
            await insertCrop(tx, orgId, { fieldId: id, season: c.season, crop: c.crop, name: c.name, variety: c.variety, role: c.role, areaHa: shrink(c.areaHa, share), notes: c.notes, plannedYield: c.plannedYield, plannedUnit: c.plannedUnit });
          }
          for (const c of cuts.filter((c) => overlaps(c.geometry, piece))) {
            await tx.insert(fieldExclusions).values({ ...c, id: randomUUID(), fieldId: id, createdAt: new Date(), updatedAt: new Date() });
          }
        } else {
          // What the farmer typed as the usable area was the whole field's; the piece's own outline is its area now.
          await tx
            .update(assets)
            .set({ name: body.names[i]!, details: { ...field.details, usableAreaHa: null }, updatedAt: new Date() })
            .where(and(eq(assets.id, id), eq(assets.orgId, orgId)));
          const gone = cuts.filter((c) => !overlaps(c.geometry, piece)).map((c) => c.id);
          if (gone.length) await tx.delete(fieldExclusions).where(and(eq(fieldExclusions.orgId, orgId), inArray(fieldExclusions.id, gone)));
          for (const c of ahead.filter((c) => c.areaHa !== null)) await tx.update(crops).set({ areaHa: shrink(c.areaHa, share), updatedAt: new Date() }).where(eq(crops.id, c.id));
        }
        await setBoundary(tx, orgId, id, piece, "manual");
        const on = onField.filter((p) => overlaps(p.geometry, piece));
        if (id !== field.id && on.length) await tx.insert(fieldParcels).values(on.map((p) => ({ orgId, fieldId: id, parcelId: p.id }))).onConflictDoNothing();
      }
      // The field keeps only the parcels its piece lies on; a parcel no piece is on leaves the farm.
      const keptPiece = pieces[body.keep]!;
      for (const p of onField.filter((p) => !overlaps(p.geometry, keptPiece))) await detachParcel(tx, orgId, field.id, p.id);
      await logActivity(tx, { orgId, entityType: "asset", entityId: field.id, entityLabel: body.names[body.keep]!, actorId: req.user.id, action: "fieldSplit", data: { names: body.names.filter((_, i) => i !== body.keep) } });
    });
    return { ids };
  });

  orgRoute(app, "POST /fields/merge", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const body = fieldMergeInput.parse(req.body);
    if (new Set(body.fieldIds).size !== body.fieldIds.length) throw badRequest("validation", "fieldIds: a field is named twice");
    const rows = await Promise.all(body.fieldIds.map((id) => findField(orgId, id)));
    const lands = await Promise.all(rows.map((r) => landOf(orgId, r.id)));
    if (!areasConnected(lands.map((l) => l.boundary))) throw badRequest("fields_not_adjacent", "The fields do not share an edge");
    let merged: AreaGeometry | null;
    try {
      merged = unionAreas(lands.map((l) => l.boundary));
    } catch (err) {
      geometryFailure(err);
    }
    const outline = checked(merged, "field");
    const [keep, ...others] = rows;
    const otherIds = others.map((o) => o!.id);
    const usable = rows.every((r) => r!.details.usableAreaHa) ? Math.round(rows.reduce((sum, r) => sum + r!.details.usableAreaHa!, 0) * 1e4) / 1e4 : null;
    const name = body.name ?? keep!.name;
    await db.transaction(async (tx) => {
      await freezeFields(tx, orgId, [keep!.id]);
      const [links, cuts] = await Promise.all([
        tx
          .select({ parcelId: fieldParcels.parcelId })
          .from(fieldParcels)
          .where(and(eq(fieldParcels.orgId, orgId), inArray(fieldParcels.fieldId, otherIds))),
        tx
          .select()
          .from(fieldExclusions)
          .where(and(eq(fieldExclusions.orgId, orgId), inArray(fieldExclusions.fieldId, otherIds))),
      ]);
      // The others go the way a deleted field goes: their records, parcels and the area they had stay with them.
      for (const other of others) {
        await saveAreaAtDeletion(tx, orgId, other!.id);
        await tx
          .update(assets)
          .set({ deletedAt: new Date() })
          .where(and(eq(assets.id, other!.id), eq(assets.orgId, orgId)));
        await logActivity(tx, { orgId, entityType: "asset", entityId: other!.id, entityLabel: other!.name, actorId: req.user.id, action: "mergedInto", data: { name } });
      }
      await tx
        .update(assets)
        .set({ name, details: { ...keep!.details, usableAreaHa: usable }, updatedAt: new Date() })
        .where(and(eq(assets.id, keep!.id), eq(assets.orgId, orgId)));
      if (links.length) await tx.insert(fieldParcels).values(links.map((l) => ({ orgId, fieldId: keep!.id, parcelId: l.parcelId }))).onConflictDoNothing();
      for (const c of cuts) await tx.insert(fieldExclusions).values({ ...c, id: randomUUID(), fieldId: keep!.id, createdAt: new Date(), updatedAt: new Date() });
      // Fields made of whole parcels stay so; otherwise the joined outline is kept as drawn.
      if (lands.every((l) => l.boundarySource === "parcels" && l.parcelCount > 0)) await resetBoundary(tx, orgId, keep!.id);
      else await setBoundary(tx, orgId, keep!.id, outline, "manual");
      await logActivity(tx, { orgId, entityType: "asset", entityId: keep!.id, entityLabel: name, actorId: req.user.id, action: "fieldMerged", data: { names: others.map((o) => o!.name) } });
    });
    return { id: keep!.id };
  });

  orgRoute(app, "POST /fields/:id/exclusions", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const body = exclusionInput.parse(req.body);
    const land = await landOf(orgId, field.id);
    if (land.exclusionCount >= MAX_EXCLUSIONS_PER_FIELD) throw badRequest("too_many_exclusions", `A field can have at most ${MAX_EXCLUSIONS_PER_FIELD} excluded areas`);
    const geometry = exclusionShape(body, land.boundary);
    const id = randomUUID();
    await db.transaction(async (tx) => {
      await tx.insert(fieldExclusions).values({ id, orgId, fieldId: field.id, name: body.name, kind: body.kind, geometry, line: body.kind === "buffer" ? body.line : null, widthM: body.kind === "buffer" ? body.widthM : null });
      await logActivity(tx, { orgId, entityType: "asset", entityId: field.id, entityLabel: field.name, actorId: req.user.id, action: "exclusionAdded", data: { name: body.name } });
    });
    return { id };
  });

  const findExclusion = async (orgId: string, fieldId: string, id: string) => {
    const [row] = await db
      .select()
      .from(fieldExclusions)
      .where(and(eq(fieldExclusions.orgId, orgId), eq(fieldExclusions.fieldId, fieldId), eq(fieldExclusions.id, id)));
    if (!row) throw notFound("Excluded area");
    return row;
  };

  orgRoute(app, "PUT /fields/:id/exclusions/:exclusionId", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const row = await findExclusion(orgId, field.id, req.params.exclusionId);
    const body = exclusionInput.parse(req.body);
    const geometry = exclusionShape(body, (await landOf(orgId, field.id)).boundary);
    await db
      .update(fieldExclusions)
      .set({ name: body.name, kind: body.kind, geometry, line: body.kind === "buffer" ? body.line : null, widthM: body.kind === "buffer" ? body.widthM : null, updatedAt: new Date() })
      .where(eq(fieldExclusions.id, row.id));
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /fields/:id/exclusions/:exclusionId", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const row = await findExclusion(orgId, field.id, req.params.exclusionId);
    await db.transaction(async (tx) => {
      await tx.delete(fieldExclusions).where(eq(fieldExclusions.id, row.id));
      await logActivity(tx, { orgId, entityType: "asset", entityId: field.id, entityLabel: field.name, actorId: req.user.id, action: "exclusionRemoved", data: { name: row.name } });
    });
    return { ok: true as const };
  });
}
