import type { AreaGeometry } from "@sierra/shared";
import type { SatelliteSource } from "../../db/schema.js";
import { HttpError } from "../../core/errors.js";
import { containsPoint } from "./grid.js";

/*
 * Client of the Earth Search STAC catalogue (Element 84), which lists the Sentinel-2 L2A images on AWS's open data
 * bucket. No key, no account. Only the API server asks it; the images themselves are read in raster.ts.
 */

const STAC_URL = () => (process.env.STAC_URL || "https://earth-search.aws.element84.com/v1").replace(/\/$/, "");
/** Images with more cloud than this over their whole 110 km tile are not worth checking for one field. */
const MAX_TILE_CLOUD = 95;
const MAX_PAGES = 8;
const TIMEOUT_MS = 20_000;

export interface Scene extends SatelliteSource {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  /** "Sentinel-2B". */
  satellite: string;
}

type Bbox = [west: number, south: number, east: number, north: number];

interface StacItem {
  id: string;
  geometry: AreaGeometry | null;
  properties: Record<string, unknown>;
  assets: Record<string, { href?: string; "proj:transform"?: number[] } | undefined>;
}

/**
 * The digital number that stands for zero reflectance. ESA added 1000 to every pixel from processing baseline 04.00
 * (January 2022). Earth Search removes it again when it converts a file and says so in `earthsearch:boa_offset_applied`;
 * the `offset: -0.1` its `raster:bands` still lists must then not be applied a second time.
 */
export function offsetOf(properties: Record<string, unknown>) {
  if (properties["earthsearch:boa_offset_applied"] === true) return 0;
  const baseline = Number(properties["s2:processing_baseline"]);
  return Number.isFinite(baseline) && baseline >= 4 ? 1000 : 0;
}

const bands = ["red", "nir", "nir08", "swir16", "scl"] as const;

/** A catalogue item as a scene, or null when it lacks a band, its grid, or does not cover the whole box. */
export function sceneOf(item: StacItem, bbox: Bbox): Scene | null {
  const p = item.properties;
  const datetime = typeof p.datetime === "string" ? p.datetime : "";
  const epsg = Number(p["proj:epsg"]);
  const transform = item.assets.red?.["proj:transform"];
  const hrefs = Object.fromEntries(bands.map((b) => [b, item.assets[b]?.href]));
  if (!/^\d{4}-\d{2}-\d{2}/.test(datetime) || !Number.isInteger(epsg) || !transform || transform.length < 6 || bands.some((b) => !hrefs[b])) return null;
  // An image at the edge of the satellite's swath covers part of its tile; it must cover the whole field.
  const [w, s, e, n] = bbox;
  if (!item.geometry || ![[w, s], [w, n], [e, s], [e, n]].every((c) => containsPoint(item.geometry!, c as [number, number]))) return null;
  return {
    id: item.id,
    date: datetime.slice(0, 10),
    satellite: `Sentinel-${item.id.slice(1, 3)}`,
    epsg,
    origin: [transform[2]!, transform[5]!],
    offset: offsetOf(p),
    tileCloud: Number(p["eo:cloud_cover"] ?? 100),
    hrefs: hrefs as Scene["hrefs"],
  };
}

const baselineOf = (item: StacItem) => Number(item.properties["s2:processing_baseline"]) || 0;

/** One image per satellite, tile and day: older processings of the same pass are dropped for the newest. */
export function dedupe(items: StacItem[]) {
  const best = new Map<string, StacItem>();
  for (const item of items) {
    const [sat, tile, day] = item.id.split("_");
    const key = `${sat}_${tile}_${day}`;
    const seen = best.get(key);
    if (!seen || baselineOf(item) > baselineOf(seen) || (baselineOf(item) === baselineOf(seen) && item.id > seen.id)) best.set(key, item);
  }
  return [...best.values()];
}

const cache = new Map<string, { at: number; scenes: Scene[] }>();
const CACHE_MAX = 200;

/** For tests. */
export const clearSceneCache = () => cache.clear();

/**
 * Images that cover the whole box between two days, newest first. Kept for an hour, or a day for a window that ended
 * over a month ago (the archive no longer changes there).
 */
export async function searchScenes(bbox: Bbox, from: string, to: string): Promise<Scene[]> {
  const key = `${bbox.map((v) => v.toFixed(5)).join()}|${from}|${to}`;
  const ttl = Date.parse(to) < Date.now() - 31 * 86_400_000 ? 86_400_000 : 3_600_000;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.scenes;

  const items: StacItem[] = [];
  let body: Record<string, unknown> | undefined = {
    collections: ["sentinel-2-l2a"],
    bbox,
    datetime: `${from}T00:00:00Z/${to}T23:59:59Z`,
    limit: 100,
    sortby: [{ field: "properties.datetime", direction: "desc" }],
    query: { "eo:cloud_cover": { lt: MAX_TILE_CLOUD } },
  };
  for (let page = 0; body && page < MAX_PAGES; page++) {
    let answer: { features?: StacItem[]; links?: { rel: string; body?: Record<string, unknown> }[] };
    try {
      const res = await fetch(`${STAC_URL()}/search`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`STAC answered ${res.status}`);
      answer = (await res.json()) as typeof answer;
    } catch (err) {
      throw new HttpError(502, "satellite_unavailable", `The satellite image catalogue did not answer: ${(err as Error).message}`);
    }
    items.push(...(answer.features ?? []));
    body = answer.links?.find((l) => l.rel === "next")?.body;
  }
  const scenes = dedupe(items)
    .map((item) => sceneOf(item, bbox))
    .filter((s): s is Scene => !!s)
    .sort((a, b) => (a.date === b.date ? a.tileCloud - b.tileCloud : a.date < b.date ? 1 : -1));
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), scenes });
  return scenes;
}
