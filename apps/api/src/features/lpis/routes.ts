import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  assetInput,
  cropFromArimr,
  geometryProblem,
  lpisChanges,
  lpisImportInput,
  lpisOverlaps,
  lpisFieldName,
  lpisParcelInput,
  suggestedField,
  yearFromFileName,
  type AidGml,
  type CropCode,
  type FieldDto,
  type LpisImportDto,
  type LpisParcelDto,
  type LpisPreviewDto,
  type LpisPreviewParcelDto,
} from "@sierra/shared";
import { db } from "../../db/client.js";
import { assets, crops, lpisImports, lpisParcels, users } from "../../db/schema.js";
import { logActivity } from "../../core/activity.js";
import { requireCap } from "../../core/context.js";
import { badRequest, HttpError, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { fieldDtos, findField, setBoundary } from "../fields/index.js";
import { insertCrop, seasonQuery } from "../fieldwork/index.js";
import { readLpisUpload, type LpisUpload } from "./upload.js";

const SOURCE = "ewniosekplus-gml";
const MAX_OVERLAPS = 5;

type ParcelRow = typeof lpisParcels.$inferSelect;
type ImportRow = typeof lpisImports.$inferSelect;

export const lpisParcelDto = (r: ParcelRow): LpisParcelDto => ({
  id: r.id,
  season: r.season,
  designation: r.designation,
  cropName: r.cropName,
  cropCode: r.cropCode,
  crop: r.crop as CropCode | null,
  declaredAreaHa: r.declaredAreaHa,
  geometry: r.geometry,
  areaHa: r.areaHa,
  fieldId: r.fieldId,
  payments: r.payments,
  ecoSchemes: r.ecoSchemes,
  importedAt: r.importedAt.toISOString(),
});

const importDto = (r: ImportRow, name: string | null): LpisImportDto => ({
  season: r.season,
  source: r.source,
  fileName: r.fileName,
  importedAt: r.importedAt.toISOString(),
  importedBy: r.importedBy,
  importedByName: name,
  parcelCount: r.parcelCount,
  skipped: r.skipped,
  farmNumber: r.farmNumber,
});

/** The season of the upload's text field; required. */
function seasonOf(value: string) {
  const season = seasonQuery(value.trim());
  if (season === undefined) throw badRequest("validation", "season: a harvest year is expected");
  return season;
}

const byDesignation = (a: { designation: string }, b: { designation: string }) => a.designation.localeCompare(b.designation, "pl", { numeric: true });

async function seasonImport(orgId: string, season: number) {
  const [row] = await db
    .select({ row: lpisImports, name: users.name })
    .from(lpisImports)
    .leftJoin(users, eq(users.id, lpisImports.importedBy))
    .where(and(eq(lpisImports.orgId, orgId), eq(lpisImports.season, season)));
  return row ? importDto(row.row, row.name) : null;
}

const storedParcels = (orgId: string, season: number) =>
  db
    .select()
    .from(lpisParcels)
    .where(and(eq(lpisParcels.orgId, orgId), eq(lpisParcels.season, season)));

/**
 * The file read against the farm's fields. A file in EPSG:2180 whose positions land in Poland in either axis order
 * is read the other way too when the declared order matches no field at all while the other one does.
 */
function readAgainst(upload: LpisUpload, live: { id: string; boundary: FieldDto["boundary"] }[]) {
  const first = upload.parse();
  const touches = (g: AidGml) => g.parcels.some((p) => p.geometry && lpisOverlaps(p.geometry, live).length > 0);
  if (first.crs !== "EPSG:2180" || first.warnings.includes("axes_swapped") || !live.some((f) => f.boundary) || touches(first)) return first;
  try {
    const other = upload.parse({ swapAxes: true });
    return touches(other) ? other : first;
  } catch {
    return first;
  }
}

async function liveFields(orgId: string) {
  return (await fieldDtos(orgId)).map((f) => ({ id: f.assetId, boundary: f.boundary }));
}

/** Importing the area-aid application: the farm's declared agricultural parcels from the eWniosekPlus GML. */
export async function lpisRoutes(app: FastifyInstance) {
  orgRoute(app, "GET /lpis/imports", async (req) => {
    const rows = await db
      .select({ row: lpisImports, name: users.name })
      .from(lpisImports)
      .leftJoin(users, eq(users.id, lpisImports.importedBy))
      .where(eq(lpisImports.orgId, req.org.id))
      .orderBy(desc(lpisImports.season));
    return rows.map((r) => importDto(r.row, r.name));
  });

  orgRoute(app, "GET /lpis/parcels", async (req) => {
    const season = seasonQuery(req.query.season);
    const rows = await db
      .select({ parcel: lpisParcels })
      .from(lpisParcels)
      .innerJoin(assets, eq(assets.id, lpisParcels.fieldId))
      .where(
        and(
          eq(lpisParcels.orgId, req.org.id),
          season === undefined ? undefined : eq(lpisParcels.season, season),
          req.query.fieldId ? eq(lpisParcels.fieldId, req.query.fieldId) : undefined,
          isNull(assets.deletedAt),
        ),
      )
      .orderBy(desc(lpisParcels.season), asc(lpisParcels.designation));
    return rows.map((r) => lpisParcelDto(r.parcel)).sort((a, b) => b.season - a.season || byDesignation(a, b));
  });

  orgRoute(app, "POST /lpis/preview", async (req): Promise<LpisPreviewDto> => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const upload = await readLpisUpload(req);
    const season = seasonOf(upload.field("season"));
    const live = await liveFields(orgId);
    const gml = readAgainst(upload, live);
    const [stored, previous] = await Promise.all([storedParcels(orgId, season), seasonImport(orgId, season)]);
    const liveIds = new Set(live.map((f) => f.id));
    const inFile = new Set(gml.parcels.map((p) => p.designation));
    const parcels = gml.parcels.map((p): LpisPreviewParcelDto => {
      const overlaps = p.geometry ? lpisOverlaps(p.geometry, live).slice(0, MAX_OVERLAPS) : [];
      const problem = p.geometry ? geometryProblem(p.geometry, "field") : null;
      const before = stored.find((s) => s.designation === p.designation) ?? null;
      const changes = before ? lpisChanges(before, p) : [];
      const status = before ? (changes.length ? "changed" : "unchanged") : previous?.skipped.includes(p.designation) ? "skipped" : "new";
      const match = suggestedField(overlaps);
      const suggested: LpisPreviewParcelDto["suggested"] =
        before && liveIds.has(before.fieldId)
          ? { action: "field", fieldId: before.fieldId }
          : status === "skipped"
            ? { action: "skip" }
            : match
              ? { action: "field", fieldId: match }
              : p.geometry && !problem
                ? { action: "create" }
                : { action: "skip" };
      // A crop the farmer confirmed before stays as confirmed while the declared crop is the same.
      const crop = before && !changes.includes("crop") ? (before.crop as CropCode | null) : cropFromArimr(p.cropName);
      return {
        ...p,
        crop,
        problem,
        overlaps,
        suggested,
        status,
        changes,
        before: before && {
          id: before.id,
          fieldId: before.fieldId,
          cropName: before.cropName,
          cropCode: before.cropCode,
          crop: before.crop as CropCode | null,
          declaredAreaHa: before.declaredAreaHa,
          areaHa: before.areaHa,
        },
      };
    });
    return {
      season,
      fileName: upload.fileName,
      crs: gml.crs,
      farmNumber: gml.farmNumber,
      yearHint: yearFromFileName(upload.fileName),
      warnings: gml.warnings,
      parcels,
      removed: stored
        .filter((s) => !inFile.has(s.designation))
        .map(lpisParcelDto)
        .sort(byDesignation),
      previous,
    };
  });

  orgRoute(app, "POST /lpis/import", async (req) => {
    requireCap(req, "assets.manage");
    const orgId = req.org.id;
    const upload = await readLpisUpload(req);
    let data: unknown;
    try {
      data = JSON.parse(upload.field("data") || "null");
    } catch {
      throw badRequest("validation", "data: JSON is expected");
    }
    const body = lpisImportInput.parse(data);
    const live = await liveFields(orgId);
    const gml = readAgainst(upload, live);
    const parcels = new Map(gml.parcels.map((p) => [p.designation, p]));
    const seen = new Set<string>();
    for (const d of body.decisions) {
      if (seen.has(d.designation)) throw badRequest("validation", `decisions: ${d.designation} is decided twice`);
      seen.add(d.designation);
      // The screen decided on another file than this one.
      if (!parcels.has(d.designation)) throw new HttpError(409, "lpis_file_changed", `The file has no parcel ${d.designation}`);
    }
    const kept = body.decisions.filter((d) => d.action !== "skip");
    // Fields named by the client must be the farm's live fields.
    const targets = new Map<string, Awaited<ReturnType<typeof findField>>>();
    for (const d of kept) if (d.action === "field" && !targets.has(d.fieldId!)) targets.set(d.fieldId!, await findField(orgId, d.fieldId!));
    for (const d of kept.filter((d) => d.action === "create")) {
      const geometry = parcels.get(d.designation)!.geometry;
      if (!geometry) throw badRequest("lpis_no_outline", `Parcel ${d.designation} has no outline to make a field of`);
      const problem = geometryProblem(geometry, "field");
      if (problem) throw badRequest(problem, `Parcel ${d.designation} cannot become a field: ${problem}`);
    }
    const season = body.season;
    const now = new Date();
    const result = await db.transaction(async (tx) => {
      const stored = await tx
        .select()
        .from(lpisParcels)
        .where(and(eq(lpisParcels.orgId, orgId), eq(lpisParcels.season, season)));
      const keep = new Set(kept.map((d) => d.designation));
      const gone = stored.filter((s) => !keep.has(s.designation));
      if (gone.length)
        await tx.delete(lpisParcels).where(
          and(
            eq(lpisParcels.orgId, orgId),
            inArray(
              lpisParcels.id,
              gone.map((g) => g.id),
            ),
          ),
        );
      const createdFieldIds: string[] = [];
      const touched = new Map<string, { name: string; designations: string[] }>();
      let cropsSet = 0;
      for (const d of kept) {
        const p = parcels.get(d.designation)!;
        let fieldId: string;
        let fieldName: string;
        if (d.action === "create") {
          fieldId = randomUUID();
          const values = assetInput.parse({ kind: "field", name: d.name ?? lpisFieldName(p.designation, p.cropName), type: d.crop === "grass" ? "meadow" : "arable", details: {} });
          fieldName = values.name;
          await tx.insert(assets).values({ id: fieldId, orgId, ...values });
          await setBoundary(tx, orgId, fieldId, p.geometry!, "manual");
          await logActivity(tx, { orgId, entityType: "asset", entityId: fieldId, entityLabel: fieldName, actorId: req.user.id, action: "created" });
          createdFieldIds.push(fieldId);
        } else {
          const target = targets.get(d.fieldId!)!;
          fieldId = target.id;
          fieldName = target.name;
        }
        const values = {
          fieldId,
          cropName: p.cropName,
          cropCode: p.cropCode,
          crop: d.crop,
          declaredAreaHa: p.declaredAreaHa,
          geometry: p.geometry,
          areaHa: p.areaHa,
          payments: p.payments,
          ecoSchemes: p.ecoSchemes,
          importedAt: now,
        };
        const before = stored.find((s) => s.designation === d.designation);
        if (before) await tx.update(lpisParcels).set(values).where(eq(lpisParcels.id, before.id));
        else await tx.insert(lpisParcels).values({ id: randomUUID(), orgId, season, designation: d.designation, ...values });
        if (d.setCrop && (d.crop || p.cropName)) {
          const [main] = await tx
            .select({ id: crops.id })
            .from(crops)
            .where(and(eq(crops.orgId, orgId), eq(crops.fieldId, fieldId), eq(crops.season, season), eq(crops.role, "main")))
            .limit(1);
          if (!main) {
            const crop = d.crop ?? "other";
            await insertCrop(tx, orgId, { fieldId, season, crop, name: crop === "other" ? (p.cropName ?? "").slice(0, 80) || null : null, role: "main" });
            cropsSet++;
          }
        }
        const entry = touched.get(fieldId) ?? { name: fieldName, designations: [] };
        entry.designations.push(d.designation);
        touched.set(fieldId, entry);
      }
      for (const [fieldId, t] of touched) {
        await logActivity(tx, { orgId, entityType: "asset", entityId: fieldId, entityLabel: t.name, actorId: req.user.id, action: "lpisImported", data: { season, designations: t.designations } });
      }
      const skipped = gml.parcels.map((p) => p.designation).filter((d) => !keep.has(d));
      const values = { source: SOURCE, fileName: upload.fileName.slice(0, 200), farmNumber: gml.farmNumber?.slice(0, 40) ?? null, parcelCount: kept.length, skipped, importedBy: req.user.id, importedAt: now };
      await tx
        .insert(lpisImports)
        .values({ id: randomUUID(), orgId, season, ...values })
        .onConflictDoUpdate({ target: [lpisImports.orgId, lpisImports.season], set: values });
      return { season, imported: kept.length, createdFieldIds, cropsSet, removed: gone.length };
    });
    return result;
  });

  const findParcel = async (req: FastifyRequest<{ Params: { id: string } }>) => {
    const [row] = await db
      .select()
      .from(lpisParcels)
      .where(and(eq(lpisParcels.orgId, req.org.id), eq(lpisParcels.id, req.params.id)));
    if (!row) throw notFound("Agricultural parcel");
    return row;
  };

  orgRoute(app, "PATCH /lpis/parcels/:id", async (req) => {
    requireCap(req, "assets.manage");
    const row = await findParcel(req);
    const field = await findField(req.org.id, lpisParcelInput.parse(req.body).fieldId);
    await db.transaction(async (tx) => {
      await tx.update(lpisParcels).set({ fieldId: field.id }).where(eq(lpisParcels.id, row.id));
      await logActivity(tx, { orgId: req.org.id, entityType: "asset", entityId: field.id, entityLabel: field.name, actorId: req.user.id, action: "lpisImported", data: { season: row.season, designations: [row.designation] } });
    });
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /lpis/parcels/:id", async (req) => {
    requireCap(req, "assets.manage");
    const row = await findParcel(req);
    await db.transaction(async (tx) => {
      await tx.delete(lpisParcels).where(eq(lpisParcels.id, row.id));
      await tx
        .update(lpisImports)
        .set({ parcelCount: (await tx.select({ id: lpisParcels.id }).from(lpisParcels).where(and(eq(lpisParcels.orgId, req.org.id), eq(lpisParcels.season, row.season)))).length })
        .where(and(eq(lpisImports.orgId, req.org.id), eq(lpisImports.season, row.season)));
    });
    return { ok: true as const };
  });

  orgRoute(app, "DELETE /lpis/imports/:season", async (req) => {
    requireCap(req, "assets.manage");
    const season = seasonQuery(req.params.season);
    if (season === undefined) throw badRequest("validation", "season: a harvest year is expected");
    await db.transaction(async (tx) => {
      await tx.delete(lpisParcels).where(and(eq(lpisParcels.orgId, req.org.id), eq(lpisParcels.season, season)));
      await tx.delete(lpisImports).where(and(eq(lpisImports.orgId, req.org.id), eq(lpisImports.season, season)));
    });
    return { ok: true as const };
  });
}

