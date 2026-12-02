import proj4 from "proj4";
import type { AreaGeometry, SatelliteGridDto } from "@sierra/shared";

/*
 * Where a field lies on a Sentinel-2 image. Images come in the UTM zone of their tile (EPSG:32633 or 32634 in Poland)
 * with square pixels of 10 m (red, near-infrared) and 20 m (the other bands and the scene classification).
 * Outlines are stored in WGS84; here they are projected into the image's grid.
 */

/** Margin read around the field, metres: the edge pixels and a little of the surroundings. */
const PAD = 20;
/** Largest window read for one field, in 10 m pixels a side: 3 km, a bounding box of 900 ha. */
export const MAX_SIDE = 300;

/** Even-odd test of a point against an outline's rings (holes included), in whatever plane coordinates the outline uses. */
export function containsPoint(geometry: AreaGeometry, [x, y]: [number, number]) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some((rings) => {
    let inside = false;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i] as [number, number];
        const [xj, yj] = ring[j] as [number, number];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  });
}

const utmDef = (epsg: number) => {
  const zone = epsg - 32600;
  if (zone < 1 || zone > 60) throw new Error(`Not a northern UTM zone: EPSG:${epsg}`);
  return `+proj=utm +zone=${zone} +datum=WGS84 +units=m +no_defs`;
};

const converters = new Map<number, proj4.Converter>();
function converter(epsg: number) {
  let c = converters.get(epsg);
  if (!c) converters.set(epsg, (c = proj4("EPSG:4326", utmDef(epsg))));
  return c;
}

export const toUtm = (epsg: number, lonLat: [number, number]) => converter(epsg).forward(lonLat) as [number, number];
export const toLonLat = (epsg: number, xy: [number, number]) => converter(epsg).inverse(xy) as [number, number];

const mapRings = (geometry: AreaGeometry, f: (p: [number, number]) => [number, number]): AreaGeometry =>
  geometry.type === "Polygon"
    ? { type: "Polygon", coordinates: geometry.coordinates.map((ring) => ring.map((p) => f(p as [number, number]))) }
    : { type: "MultiPolygon", coordinates: geometry.coordinates.map((poly) => poly.map((ring) => ring.map((p) => f(p as [number, number])))) };

/** West, south, east, north of an outline in WGS84. */
export function bboxOf(geometry: AreaGeometry): [number, number, number, number] {
  const points = (geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates).flatMap((poly) => poly[0] ?? []);
  const xs = points.map((p) => p[0]!);
  const ys = points.map((p) => p[1]!);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export interface FieldGrid {
  epsg: number;
  /** West and north edge of the window, metres; on the image's 20 m grid, so the 10 m grid fits it exactly twice. */
  x: number;
  y: number;
  /** Window in the image's 10 m pixels: first column and row. */
  col: number;
  row: number;
  /** Size in 10 m pixels; always even. */
  width: number;
  height: number;
  /** 1 where the pixel's centre is inside the outline, per 10 m and per 20 m pixel. */
  inside10: Uint8Array;
  inside20: Uint8Array;
}

/**
 * The window of an image (whose 10 m grid starts at `origin`) that holds a field, or null when the field is larger than
 * the server reads in one go.
 */
export function fieldGrid(boundary: AreaGeometry, epsg: number, origin: [number, number]): FieldGrid | null {
  const projected = mapRings(boundary, (p) => toUtm(epsg, p));
  const [west, south, east, north] = bboxOf(projected);
  const [ox, oy] = origin;
  const c0 = Math.floor((west - PAD - ox) / 20);
  const c1 = Math.ceil((east + PAD - ox) / 20);
  const r0 = Math.floor((oy - north - PAD) / 20);
  const r1 = Math.ceil((oy - south + PAD) / 20);
  const width = (c1 - c0) * 2;
  const height = (r1 - r0) * 2;
  if (width > MAX_SIDE || height > MAX_SIDE) return null;
  const x = ox + c0 * 20;
  const y = oy - r0 * 20;
  const insideAt = (size: number, w: number, h: number) => {
    const out = new Uint8Array(w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) out[r * w + c] = containsPoint(projected, [x + (c + 0.5) * size, y - (r + 0.5) * size]) ? 1 : 0;
    return out;
  };
  return { epsg, x, y, col: c0 * 2, row: r0 * 2, width, height, inside10: insideAt(10, width, height), inside20: insideAt(20, width / 2, height / 2) };
}

/** The grid of one resolution as the API describes it, with its corners in WGS84. */
export function gridDto(g: FieldGrid, size: 10 | 20): SatelliteGridDto {
  const width = (g.width * 10) / size;
  const height = (g.height * 10) / size;
  const east = g.x + width * size;
  const south = g.y - height * size;
  return {
    epsg: g.epsg,
    x: g.x,
    y: g.y,
    size,
    width,
    height,
    corners: { nw: toLonLat(g.epsg, [g.x, g.y]), ne: toLonLat(g.epsg, [east, g.y]), se: toLonLat(g.epsg, [east, south]), sw: toLonLat(g.epsg, [g.x, south]) },
  };
}
