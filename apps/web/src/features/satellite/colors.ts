import { skyCodes, type SatelliteIndex, type SatelliteLayerDto } from "@sierra/shared";

/*
 * Colours of the index maps. Pure functions, so the legend, the map and the tests agree.
 *
 * Two scales:
 *   field: stretched between the field's own 2nd and 98th percentile on that date, to show where in the field the crop
 *          is weaker or stronger even when the whole field is healthy. Not comparable between dates or fields.
 *   fixed: one range per index, comparable between dates and fields; a uniform field is one colour.
 */

export type SatelliteScale = "field" | "fixed";

/** Colour stops from low to high. NDVI: red–yellow–green as in other farm apps. NDMI: dry brown to wet blue. */
export const ramps: Record<SatelliteIndex, string[]> = {
  ndvi: ["#a50026", "#f46d43", "#fee08b", "#a6d96a", "#1a9850"],
  ndmi: ["#8c510a", "#d8b365", "#f6e8c3", "#67a9cf", "#2166ac"],
};

/** Fixed ranges: NDVI from bare soil to a dense crop, NDMI from dry soil to a crop full of water. */
export const fixedRange: Record<SatelliteIndex, [number, number]> = { ndvi: [0, 0.9], ndmi: [-0.2, 0.5] };

/** A field stretched over less than this would turn noise into colour. */
const MIN_SPAN = 0.1;

/** Grey for pixels the satellite did not see clearly; drawn hatched on the map. */
export const hiddenColor = "#b8b8b8";

export function rangeOf(layer: SatelliteLayerDto, scale: SatelliteScale): [number, number] {
  const { p2, p98 } = layer.stats;
  if (scale === "fixed" || p2 === null || p98 === null) return fixedRange[layer.index];
  if (p98 - p2 >= MIN_SPAN) return [p2, p98];
  const mid = (p2 + p98) / 2;
  return [mid - MIN_SPAN / 2, mid + MIN_SPAN / 2];
}

const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** Colour of a value on a ramp between `lo` and `hi`; values beyond take the end colour. */
export function colorAt(index: SatelliteIndex, value: number, [lo, hi]: [number, number]): [number, number, number] {
  const stops = ramps[index].map(rgbOf);
  const t = Math.min(1, Math.max(0, (value - lo) / (hi - lo))) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(t));
  const f = t - i;
  const [a, b] = [stops[i]!, stops[i + 1]!];
  return [0, 1, 2].map((k) => Math.round(a[k]! + (b[k]! - a[k]!) * f)) as [number, number, number];
}

/** What the map draws: one RGBA colour per pixel (alpha 0 where nothing is drawn) and which pixels to hatch. */
export function colorize(layer: SatelliteLayerDto, range: [number, number]) {
  const n = layer.values.length;
  const rgba = new Uint8ClampedArray(n * 4);
  const hatch = new Uint8Array(n);
  const hidden = rgbOf(hiddenColor);
  for (let i = 0; i < n; i++) {
    const v = layer.values[i];
    const color = v !== null && v !== undefined ? colorAt(layer.index, v, range) : layer.sky[i] === skyCodes.nodata && layer.inside[i] !== "1" ? null : hidden;
    if (!color) continue;
    if (v === null || v === undefined) hatch[i] = 1;
    rgba.set([...color, 255], i * 4);
  }
  return { rgba, hatch };
}

/** The pixel under a point, from the grid's corners (the grid is a parallelogram on the map to within centimetres). */
export function pixelAt(layer: SatelliteLayerDto, lon: number, lat: number): number | null {
  const { nw, ne, sw } = layer.grid.corners;
  const ax = ne[0] - nw[0];
  const ay = ne[1] - nw[1];
  const bx = sw[0] - nw[0];
  const by = sw[1] - nw[1];
  const det = ax * by - ay * bx;
  const dx = lon - nw[0];
  const dy = lat - nw[1];
  const u = (dx * by - dy * bx) / det;
  const v = (ax * dy - ay * dx) / det;
  if (u < 0 || u >= 1 || v < 0 || v >= 1) return null;
  return Math.floor(v * layer.grid.height) * layer.grid.width + Math.floor(u * layer.grid.width);
}

/** Share of the field's pixels without a clear view, 0–100. */
export const hiddenPct = (layer: SatelliteLayerDto) => (layer.stats.pixels ? Math.round(((layer.stats.pixels - layer.stats.clear) / layer.stats.pixels) * 100) : 0);
