import { and, eq, isNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { parcelPointInput, parcelSearchInput, parcelTerytInput } from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, fieldParcels, parcels } from "../../db/schema.js";
import { logActivity } from "../../core/activity.js";
import { requireCap } from "../../core/context.js";
import { badRequest, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { onAssetDelete, onAssetUpdate } from "../assets/index.js";
import { findField } from "./access.js";
import { geometryRoutes } from "./geometry-routes.js";
import { lookupParcel, lookupParcelAt, searchParcels } from "./geoportal.js";
import { attachParcel, detachParcel, fieldDetailDto, fieldDtos, fieldsOnParcel, freezeFields, saveAreaAtDeletion } from "./land.js";

const MAX_PARCELS_PER_FIELD = 200;

/** How close a parcel is to the ones the farm already has: 0 same precinct, then commune, county, voivodeship; 4 elsewhere. */
function closeness(teryt: string, known: string[]) {
  // `022602_1.0003.59`: voivodeship `02`, county `0226`, commune `022602_1`, precinct `022602_1.0003.`
  const levels = [teryt.slice(0, teryt.indexOf(".", 9) + 1), teryt.slice(0, 8), teryt.slice(0, 4), teryt.slice(0, 2)];
  const level = levels.findIndex((prefix) => known.some((k) => k.startsWith(prefix)));
  return level === -1 ? levels.length : level;
}

/** The parcels on one field, with the ids the field links them by. */
const linkedParcels = (orgId: string, fieldId: string) =>
  db
    .select({ id: parcels.id, teryt: parcels.teryt, number: parcels.number })
    .from(fieldParcels)
    .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
    .where(and(eq(fieldParcels.orgId, orgId), eq(fieldParcels.fieldId, fieldId)));

export async function fieldRoutes(app: FastifyInstance) {
  // A deleted field's past seasons keep the area it had.
  onAssetDelete("field", saveAreaAtDeletion);
  // So do its past seasons when its usable area is edited.
  onAssetUpdate("field", async (tx, orgId, id, patch) => {
    if ("details" in patch) await freezeFields(tx, orgId, [id]);
  });

  orgRoute(app, "GET /fields", async (req) => fieldDtos(req.org.id));

  orgRoute(app, "GET /fields/:id", async (req) => {
    const field = await findField(req.org.id, req.params.id);
    return fieldDetailDto(req.org.id, field.id);
  });

  // Geoportal lookups spend a budget shared by the whole server, so they are for the people who can add parcels.
  const lookupLimit = { config: { rateLimit: { max: Number(process.env.GEOPORTAL_RATE_LIMIT || 60), timeWindow: "1 minute" } } };

  orgRoute(app, "GET /geoportal/parcels", lookupLimit, async (req) => {
    requireCap(req, "assets.manage");
    const found = await searchParcels(parcelSearchInput.parse(req.query));
    if (found.length < 2) return found;
    // A precinct name repeats across Poland; the farm's own neighbourhood goes first. Land of deleted fields is not the farm's any more.
    const known = (
      await db
        .selectDistinct({ teryt: parcels.teryt })
        .from(fieldParcels)
        .innerJoin(parcels, eq(parcels.id, fieldParcels.parcelId))
        .innerJoin(assets, eq(assets.id, fieldParcels.fieldId))
        .where(and(eq(fieldParcels.orgId, req.org.id), isNull(assets.deletedAt)))
    ).map((p) => p.teryt);
    return found
      .map((ref, index) => ({ ref, index, rank: closeness(ref.teryt, known) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map((x) => x.ref);
  });

  orgRoute(app, "GET /geoportal/parcel", lookupLimit, async (req) => {
    requireCap(req, "assets.manage");
    return lookupParcel(parcelTerytInput.parse(req.query).teryt);
  });

  orgRoute(app, "GET /geoportal/parcel-at", lookupLimit, async (req) => {
    requireCap(req, "assets.manage");
    const { lon, lat } = parcelPointInput.parse(req.query);
    return lookupParcelAt(lon, lat);
  });

  // The client names the parcel; boundary and area always come from Geoportal (cached from the preview), never from the request.
  orgRoute(app, "POST /fields/:id/parcels", lookupLimit, async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const { teryt } = parcelTerytInput.parse(req.body);
    const linked = await linkedParcels(orgId, field.id);
    if (linked.length >= MAX_PARCELS_PER_FIELD) throw badRequest("too_many_parcels", `A field can have at most ${MAX_PARCELS_PER_FIELD} parcels`);
    const parcel = await lookupParcel(teryt);
    const id = await db.transaction(async (tx) => {
      // A parcel already in the farm is refreshed for every field on it, so their past seasons keep their areas too.
      await freezeFields(tx, orgId, [...new Set([field.id, ...(await fieldsOnParcel(tx, orgId, parcel.teryt))])]);
      const parcelId = await attachParcel(tx, orgId, field.id, parcel);
      if (!linked.some((l) => l.teryt === parcel.teryt)) {
        await logActivity(tx, { orgId, entityType: "asset", entityId: field.id, entityLabel: field.name, actorId: req.user.id, action: "parcelAdded", data: { teryt: parcel.teryt, number: parcel.number } });
      }
      return parcelId;
    });
    return { id };
  });

  /** Takes the parcel's boundary, area and soil classes from Geoportal again, e.g. after the land register was unreachable. */
  orgRoute(app, "POST /fields/:id/parcels/:parcelId/refresh", lookupLimit, async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const row = (await linkedParcels(orgId, field.id)).find((p) => p.id === req.params.parcelId);
    if (!row) throw notFound("Parcel");
    const parcel = await lookupParcel(row.teryt, { fresh: true });
    // ULDK can answer with a fuller identifier than it was asked for; keep updating the row the field points at.
    await db.transaction(async (tx) => {
      await freezeFields(tx, orgId, [...new Set([field.id, ...(await fieldsOnParcel(tx, orgId, row.teryt))])]);
      await attachParcel(tx, orgId, field.id, { ...parcel, teryt: row.teryt });
    });
    return { ok: true as const, registry: parcel.registry };
  });

  orgRoute(app, "DELETE /fields/:id/parcels/:parcelId", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const row = (await linkedParcels(orgId, field.id)).find((p) => p.id === req.params.parcelId);
    if (!row) throw notFound("Parcel");
    await db.transaction(async (tx) => {
      await freezeFields(tx, orgId, [field.id]);
      await detachParcel(tx, orgId, field.id, row.id);
      await logActivity(tx, { orgId, entityType: "asset", entityId: field.id, entityLabel: field.name, actorId: req.user.id, action: "parcelRemoved", data: { teryt: row.teryt, number: row.number } });
    });
    return { ok: true as const };
  });

  await geometryRoutes(app);
}
