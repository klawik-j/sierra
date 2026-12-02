import { fromUrl } from "geotiff";
import { skyCodes, type SatelliteIndex, type SatelliteLayerDto, type SatelliteStatsDto } from "@sierra/shared";
import type { SatelliteSource } from "../../db/schema.js";
import { gridDto, type FieldGrid } from "./grid.js";

/*
 * Reads the part of a Sentinel-2 image that covers a field and turns it into index maps.
 *
 * The bands are cloud-optimised GeoTIFFs on a public bucket. `geotiff` asks for byte ranges: the file's header (64 KB)
 * and the internal tiles under the window. A tile is 1024 px a side, so a field costs one tile per band whatever its
 * size, about 1–1.5 MB each, unless it straddles a tile edge.
 */

const READ_TIMEOUT_MS = 30_000;
type Raster = ArrayLike<number>;

/** Window of a band in its own pixels: 10 m bands use the field's window as it is, 20 m bands half of it. */
const windowOf = (g: FieldGrid, size: 10 | 20) => {
  const k = size / 10;
  return [g.col / k, g.row / k, (g.col + g.width) / k, (g.row + g.height) / k];
};

/** Reads a window of one band, after checking that the file's grid is the one the catalogue described. */
export async function readBand(href: string, source: SatelliteSource, g: FieldGrid, size: 10 | 20): Promise<Raster> {
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
  const image = await (await fromUrl(href, {}, signal)).getImage();
  const [ox, oy] = image.getOrigin();
  const [rx, ry] = image.getResolution();
  if (ox !== source.origin[0] || oy !== source.origin[1] || rx !== size || ry !== -size) {
    throw new Error(`Unexpected grid in ${href}: origin ${ox},${oy}, pixel ${rx}×${ry}`);
  }
  const [data] = (await image.readRasters({ window: windowOf(g, size), signal })) as unknown as Raster[];
  return data!;
}

/** Scene classification (SCL) of Sen2Cor to what the satellite saw. */
export function skyOf(scl: number): string {
  // 4 vegetation, 5 bare soil, 6 water, 7 unclassified (mostly low-probability cloud that turned out clear).
  if (scl >= 4 && scl <= 7) return skyCodes.clear;
  // 8 and 9 cloud, 10 thin cirrus.
  if (scl >= 8 && scl <= 10) return skyCodes.cloud;
  // 3 cloud shadow, 2 dark area (topographic or cloud shadow the classifier could not tell apart).
  if (scl === 2 || scl === 3) return skyCodes.shadow;
  if (scl === 11) return skyCodes.snow;
  // 0 no data (outside the swath), 1 saturated or defective.
  return skyCodes.nodata;
}

/** Percent of the field's 10 m pixels whose 20 m classification pixel is clear. */
export function clearPctOf(g: FieldGrid, scl: Raster) {
  let inside = 0;
  let clear = 0;
  const w20 = g.width / 2;
  for (let r = 0; r < g.height; r++) {
    for (let c = 0; c < g.width; c++) {
      if (!g.inside10[r * g.width + c]) continue;
      inside++;
      if (skyOf(scl[(r >> 1) * w20 + (c >> 1)]!) === skyCodes.clear) clear++;
    }
  }
  return inside ? Math.round((clear / inside) * 100) : 0;
}

/** How much of the field one image saw clearly; reads only the classification band (one small tile). */
export async function checkScene(source: SatelliteSource, g: FieldGrid) {
  return clearPctOf(g, await readBand(source.hrefs.scl, source, g, 20));
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** (a − b) / (a + b) of two digital numbers after taking off the offset; null without a signal. */
export function normalizedDifference(a: number, b: number, offset: number) {
  if (a === 0 || b === 0) return null;
  const ra = Math.max(0, a - offset);
  const rb = Math.max(0, b - offset);
  return ra + rb > 0 ? (ra - rb) / (ra + rb) : null;
}

export function statsOf(values: (number | null)[], inside: Uint8Array): SatelliteStatsDto {
  const seen: number[] = [];
  let pixels = 0;
  for (let i = 0; i < values.length; i++) {
    if (!inside[i]) continue;
    pixels++;
    const v = values[i];
    if (v !== null && v !== undefined) seen.push(v);
  }
  if (!seen.length) return { pixels, clear: 0, mean: null, min: null, max: null, p2: null, p98: null };
  seen.sort((a, b) => a - b);
  const at = (q: number) => seen[Math.min(seen.length - 1, Math.max(0, Math.round(q * (seen.length - 1))))]!;
  return { pixels, clear: seen.length, mean: round3(seen.reduce((s, v) => s + v, 0) / seen.length), min: seen[0]!, max: seen.at(-1)!, p2: at(0.02), p98: at(0.98) };
}

/** One index on its grid from two bands of the same resolution and the 20 m classification. */
export function indexLayer(index: SatelliteIndex, g: FieldGrid, size: 10 | 20, a: Raster, b: Raster, scl: Raster, offset: number): SatelliteLayerDto {
  const grid = gridDto(g, size);
  const k = size / 10;
  const w20 = g.width / 2;
  const values: (number | null)[] = [];
  let sky = "";
  let inside = "";
  const insideMask = size === 10 ? g.inside10 : g.inside20;
  for (let r = 0; r < grid.height; r++) {
    for (let c = 0; c < grid.width; c++) {
      const i = r * grid.width + c;
      const v = normalizedDifference(a[i]!, b[i]!, offset);
      let state = skyOf(scl[Math.floor((r * k) / 2) * w20 + Math.floor((c * k) / 2)]!);
      if (v === null) state = skyCodes.nodata;
      sky += state;
      inside += insideMask[i] ? "1" : "0";
      values.push(state === skyCodes.clear && v !== null ? round3(v) : null);
    }
  }
  return { index, grid, values, sky, inside, stats: statsOf(values, insideMask) };
}

/**
 * Both index maps of one image for one field. Reads five bands: red and near-infrared at 10 m, narrow near-infrared (B8A),
 * short-wave infrared (B11) and the classification at 20 m.
 *   NDVI = (B08 − B04) / (B08 + B04)
 *   NDMI = (B8A − B11) / (B8A + B11)
 */
export async function computeLayers(source: SatelliteSource, g: FieldGrid) {
  const [red, nir, nir08, swir16, scl] = await Promise.all([
    readBand(source.hrefs.red, source, g, 10),
    readBand(source.hrefs.nir, source, g, 10),
    readBand(source.hrefs.nir08, source, g, 20),
    readBand(source.hrefs.swir16, source, g, 20),
    readBand(source.hrefs.scl, source, g, 20),
  ]);
  return {
    clearPct: clearPctOf(g, scl),
    ndvi: indexLayer("ndvi", g, 10, nir, red, scl, source.offset),
    ndmi: indexLayer("ndmi", g, 20, nir08, swir16, scl, source.offset),
  };
}
