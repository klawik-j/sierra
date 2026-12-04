import { and, desc, eq, gte, inArray, isNotNull, lte, lt } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { isCalendarDay, protectionRows, seasonWindow, type FieldCardDto, type ProtectionRecordDto } from "@sierra/shared";
import { db } from "../../db/client.js";
import { crops, files, products, registerProducts, treatments, yields } from "../../db/schema.js";
import { badRequest, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { recordFields } from "../fields/index.js";
import { cropDtos, seasonQuery, treatmentDtos, yieldDtos } from "../fieldwork/index.js";
import { fileDto } from "../files/index.js";
import { lpisByField } from "../lpis/index.js";
import { listMembers } from "../team/index.js";

const MAX_PHOTOS = 12;

/** The period of the record: a season, or days from and to (inclusive), by default this calendar year. */
function period(query: { from?: string; to?: string; season?: string }) {
  const season = seasonQuery(query.season);
  if (season !== undefined) return { season, from: null, to: null };
  const year = new Date().getFullYear();
  const from = query.from || `${year}-01-01`;
  const to = query.to || `${year}-12-31`;
  if (!isCalendarDay(from) || !isCalendarDay(to)) throw badRequest("validation", "from, to: a day YYYY-MM-DD is expected");
  if (from > to) throw badRequest("validation", "from: must not be after to");
  return { season: null, from, to };
}

/** Midnight at the start of `day` in the server's time zone, and of the day after it, for an end that is exclusive. */
const startOf = (day: string) => new Date(`${day}T00:00:00`);
const nextDay = (day: string) => {
  const d = startOf(day);
  d.setDate(d.getDate() + 1);
  return d;
};

/** The plant protection record and the field card: documents over the fieldwork records, for every member (no prices). */
export async function recordRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /records/protection", async (req): Promise<ProtectionRecordDto> => {
    const orgId = req.org.id;
    const p = period(req.query);
    const done = await treatmentDtos(
      orgId,
      and(eq(treatments.status, "done"), p.season !== null ? eq(treatments.season, p.season) : and(gte(treatments.date, p.from!), lte(treatments.date, p.to!))),
    );
    const productIds = [...new Set(done.flatMap((t) => t.products.map((l) => l.productId)))];
    const cropIds = [...new Set(done.flatMap((t) => (t.cropId ? [t.cropId] : [])))];
    const fieldIds = [...new Set(done.map((t) => t.fieldId))];
    const [fields, lpis, cropList, productList, people] = await Promise.all([
      recordFields(orgId, fieldIds),
      lpisByField(orgId, fieldIds),
      cropIds.length ? cropDtos(orgId, inArray(crops.id, cropIds)) : [],
      productIds.length
        ? db
            .select({ id: products.id, own: products.registrationNo, register: registerProducts.registrationNo })
            .from(products)
            .leftJoin(registerProducts, eq(registerProducts.id, products.registerId))
            .where(and(eq(products.orgId, orgId), inArray(products.id, productIds)))
        : [],
      listMembers(orgId),
    ]);
    const rows = protectionRows({
      treatments: done,
      crops: cropList,
      fields: [...fields].map(([id, f]) => ({ id, name: f.name, deleted: f.deleted, parcels: f.parcels, lpis: lpis.get(id) ?? [] })),
      products: productList.map((r) => ({ id: r.id, registrationNo: r.own || r.register })),
      people: people.map((m) => ({ id: m.userId, name: m.name })),
    });
    return { ...p, rows };
  });

  orgRoute(app, "GET /records/fields/:id", async (req): Promise<FieldCardDto> => {
    const orgId = req.org.id;
    const season = seasonQuery(req.query.season);
    if (season === undefined) throw badRequest("validation", "season: a harvest year is expected");
    const id = req.params.id;
    const field = (await recordFields(orgId, [id], season)).get(id);
    if (!field) throw notFound("Field");
    const window = seasonWindow(season);
    const [lpis, cropList, done, got, photos] = await Promise.all([
      lpisByField(orgId, [id], season),
      cropDtos(orgId, and(eq(crops.fieldId, id), eq(crops.season, season))),
      treatmentDtos(orgId, and(eq(treatments.fieldId, id), eq(treatments.season, season), eq(treatments.status, "done"))),
      yieldDtos(orgId, and(eq(yields.fieldId, id), eq(yields.season, season))),
      // A deleted field's photos are not readable any more.
      field.deleted
        ? []
        : db
            .select()
            .from(files)
            .where(
              and(
                eq(files.orgId, orgId),
                eq(files.ownerType, "asset"),
                eq(files.ownerId, id),
                isNotNull(files.previewKey),
                gte(files.createdAt, startOf(window.from)),
                lt(files.createdAt, nextDay(window.to)),
              ),
            )
            .orderBy(desc(files.createdAt))
            .limit(MAX_PHOTOS),
    ]);
    const { boundary: _boundary, ...land } = field.land;
    return {
      season,
      field: { ...land, name: field.name, type: field.type, notes: field.notes, usableAreaHa: field.usableAreaHa, deleted: field.deleted },
      parcels: field.parcels,
      lpis: lpis.get(id) ?? [],
      crops: cropList,
      treatments: done.reverse(),
      yields: got.reverse(),
      photos: photos.map(fileDto),
    };
  });
}
