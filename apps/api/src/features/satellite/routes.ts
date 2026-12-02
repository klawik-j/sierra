import { createHash, randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import {
  SATELLITE_MIN_PIXELS,
  SATELLITE_MOSTLY_CLEAR,
  SATELLITE_USABLE_CLEAR,
  SCENE_ID_PATTERN,
  satelliteWindow,
  workSeason,
  type AreaGeometry,
  type SatelliteDatesDto,
  type SatelliteDateDto,
} from "@sierra/shared";
import { db } from "../../db/client.js";
import { fields, satelliteImages } from "../../db/schema.js";
import { HttpError, notFound } from "../../core/errors.js";
import { orgRoute } from "../../core/route.js";
import { findField, seasonQuery } from "../fieldwork/index.js";
import { bboxOf, fieldGrid, type FieldGrid } from "./grid.js";
import { failedRecently, failures, limiter, shared } from "./limit.js";
import { checkScene, computeLayers } from "./raster.js";
import { searchScenes, type Scene } from "./stac.js";

const pad = (n: number) => String(n).padStart(2, "0");
/** Today in the server's calendar (Europe/Warsaw in production). */
const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Changes whenever the outline does, so images kept for an old outline are never shown on a new one. */
export const shapeKeyOf = (boundary: AreaGeometry) => createHash("sha256").update(JSON.stringify(boundary)).digest("hex").slice(0, 16);

async function outlineOf(orgId: string, fieldId: string) {
  const [row] = await db
    .select({ boundary: fields.boundary })
    .from(fields)
    .where(and(eq(fields.orgId, orgId), eq(fields.assetId, fieldId)));
  return row?.boundary ?? null;
}

// The whole server reads at most three classification tiles and computes one image at a time.
const checking = limiter(3, 500);
const computing = limiter(1, 4);
const checkOnce = shared<number>();
const computeOnce = shared<Awaited<ReturnType<typeof computeLayers>>>();


const unavailable = (err: unknown) => (err instanceof HttpError ? err : new HttpError(502, "satellite_unavailable", `A satellite image could not be read: ${(err as Error).message}`));

export async function satelliteRoutes(app: FastifyInstance) {
  // The dates list is asked again every second or two while dates are being checked.
  const rate = { config: { rateLimit: { max: Number(process.env.SATELLITE_RATE_LIMIT || 120), timeWindow: "1 minute" } } };

  orgRoute(app, "GET /fields/:id/satellite", rate, async (req): Promise<SatelliteDatesDto> => {
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const today = localDay();
    const season = seasonQuery(req.query.season) ?? workSeason(today);
    const window = satelliteWindow(season);
    const to = window.to < today ? window.to : today;
    const answer: SatelliteDatesDto = { status: "ok", season, from: window.from, to, dates: [], cloudy: 0, pending: 0, failed: 0 };

    const boundary = await outlineOf(orgId, field.id);
    if (!boundary) return { ...answer, status: "no_outline" };
    // Size does not depend on which image: every Sentinel-2 tile's grid lies on the same 20 m lines of its zone.
    const [west, south, east, north] = bboxOf(boundary);
    const zone = Math.floor(((west + east) / 2 + 180) / 6) + 1;
    const probe = fieldGrid(boundary, 32600 + zone, [0, 0]);
    if (!probe) return { ...answer, status: "too_large" };
    if (probe.inside10.reduce((s, v) => s + v, 0) < SATELLITE_MIN_PIXELS) return { ...answer, status: "too_small" };
    if (window.from > today) return answer;

    const shapeKey = shapeKeyOf(boundary);
    // Images kept for an outline the field no longer has.
    await db.delete(satelliteImages).where(and(eq(satelliteImages.orgId, orgId), eq(satelliteImages.fieldId, field.id), ne(satelliteImages.shapeKey, shapeKey)));

    const scenes = await searchScenes([west, south, east, north], window.from, to);
    const rows = await db
      .select({ sceneId: satelliteImages.sceneId, clearPct: satelliteImages.clearPct })
      .from(satelliteImages)
      .where(and(eq(satelliteImages.orgId, orgId), eq(satelliteImages.fieldId, field.id), eq(satelliteImages.shapeKey, shapeKey)));
    const checked = new Map(rows.map((r) => [r.sceneId, r.clearPct]));
    const failKey = (s: Scene) => `${field.id}:${shapeKey}:${s.id}`;

    const byDate = new Map<string, Scene[]>();
    for (const s of scenes) byDate.set(s.date, [...(byDate.get(s.date) ?? []), s]);
    const settled = (list: Scene[]) => list.some((s) => (checked.get(s.id) ?? -1) >= SATELLITE_MOSTLY_CLEAR * 100);

    // Newest first, so that the latest usable image is found first; a pass with a clear view settles its day.
    const todo = [...byDate.values()].filter((list) => !settled(list)).flatMap((list) => list.filter((s) => !checked.has(s.id) && !failedRecently(failKey(s))));
    const grids = new Map<string, FieldGrid | null>();
    const gridFor = (s: Scene) => {
      const key = `${s.epsg}:${s.origin.join()}`;
      if (!grids.has(key)) grids.set(key, fieldGrid(boundary, s.epsg, s.origin));
      return grids.get(key)!;
    };
    const deadline = Date.now() + Number(process.env.SATELLITE_CHECK_BUDGET_MS || 5000);
    const check = async (s: Scene) => {
      const grid = gridFor(s);
      if (!grid || settled(byDate.get(s.date)!)) return;
      try {
        const clearPct = await checkOnce(failKey(s), () => checking(() => checkScene(s, grid)));
        await db
          .insert(satelliteImages)
          .values({ id: randomUUID(), orgId, fieldId: field.id, shapeKey, sceneId: s.id, date: s.date, clearPct, source: { epsg: s.epsg, origin: s.origin, offset: s.offset, tileCloud: s.tileCloud, hrefs: s.hrefs } })
          .onConflictDoNothing();
        checked.set(s.id, clearPct);
        failures.delete(failKey(s));
      } catch (err) {
        if (err instanceof HttpError && err.code === "satellite_busy") return;
        const f = failures.get(failKey(s));
        failures.set(failKey(s), { count: (f?.count ?? 0) + 1, at: Date.now() });
        req.log.warn({ scene: s.id, err: (err as Error).message }, "satellite check failed");
      }
    };
    await Promise.all(
      [0, 1, 2].map(async () => {
        while (todo.length && Date.now() < deadline) await check(todo.shift()!);
      }),
    );

    for (const [date, list] of byDate) {
      const best = list.filter((s) => checked.has(s.id)).sort((a, b) => checked.get(b.id)! - checked.get(a.id)!)[0];
      if (best && checked.get(best.id)! >= SATELLITE_USABLE_CLEAR * 100) answer.dates.push({ sceneId: best.id, date, clearPct: checked.get(best.id)! } satisfies SatelliteDateDto);
      else if (list.some((s) => !checked.has(s.id) && !failedRecently(failKey(s)))) answer.pending++;
      else if (list.some((s) => !checked.has(s.id))) answer.failed++;
      else answer.cloudy++;
    }
    return answer;
  });

  orgRoute(app, "GET /fields/:id/satellite/:sceneId", rate, async (req) => {
    const orgId = req.org.id;
    const field = await findField(orgId, req.params.id);
    const boundary = await outlineOf(orgId, field.id);
    if (!boundary || !SCENE_ID_PATTERN.test(req.params.sceneId)) throw notFound("Image");
    // Only an image the dates list found for this field and outline; its addresses come from the catalogue, never the client.
    const [row] = await db
      .select()
      .from(satelliteImages)
      .where(and(eq(satelliteImages.orgId, orgId), eq(satelliteImages.fieldId, field.id), eq(satelliteImages.shapeKey, shapeKeyOf(boundary)), eq(satelliteImages.sceneId, req.params.sceneId)));
    if (!row) throw notFound("Image");
    let { layers, clearPct } = row;
    if (!layers) {
      const grid = fieldGrid(boundary, row.source.epsg, row.source.origin);
      if (!grid) throw notFound("Image");
      const computed = await computeOnce(row.id, () => computing(() => computeLayers(row.source, grid))).catch((err: unknown) => {
        throw unavailable(err);
      });
      layers = { ndvi: computed.ndvi, ndmi: computed.ndmi };
      clearPct = computed.clearPct;
      await db.update(satelliteImages).set({ layers, clearPct, computedAt: new Date() }).where(eq(satelliteImages.id, row.id));
    }
    return { sceneId: row.sceneId, date: row.date, satellite: `Sentinel-${row.sceneId.slice(1, 3)}`, clearPct, ...layers };
  });
}
