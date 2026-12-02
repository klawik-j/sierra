import L from "leaflet";
import type { AreaGeometry } from "@sierra/shared";
import type { MapRaster } from "./LandMap";

/*
 * Draws a MapRaster as map tiles. Each tile is painted at the map's own zoom, pixel by pixel as quadrilaterals placed
 * from the grid's four corners, and clipped to the outline. A satellite grid in UTM is turned a degree or two against
 * the map's north, so a plain image stretched to a box would put the edge pixels up to a pixel off; this does not.
 */

const rings = (g: AreaGeometry) => (g.type === "Polygon" ? g.coordinates : g.coordinates.flat());

function hatchPattern(ctx: CanvasRenderingContext2D) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 8;
  const t = tile.getContext("2d");
  if (!t) return null;
  t.strokeStyle = "rgba(40, 40, 40, 0.55)";
  t.lineWidth = 1.5;
  t.beginPath();
  t.moveTo(0, 8);
  t.lineTo(8, 0);
  t.stroke();
  return ctx.createPattern(tile, "repeat");
}

export function rasterLayer(map: L.Map, r: MapRaster, options: { pane: string; maxZoom: number; opacity: number }) {
  const { width: w, height: h } = r;
  const nodeCache = new Map<number, Float64Array>();
  /** Map pixel positions at zoom `z` of the (w + 1) × (h + 1) corners of the grid's pixels. */
  const nodes = (z: number) => {
    let out = nodeCache.get(z);
    if (out) return out;
    const [nw, ne, se, sw] = [r.corners.nw, r.corners.ne, r.corners.se, r.corners.sw].map(([lon, lat]) => map.project(L.latLng(lat, lon), z));
    out = new Float64Array((w + 1) * (h + 1) * 2);
    for (let v = 0; v <= h; v++) {
      const b = v / h;
      for (let u = 0; u <= w; u++) {
        const a = u / w;
        const k = (v * (w + 1) + u) * 2;
        out[k] = (1 - a) * (1 - b) * nw!.x + a * (1 - b) * ne!.x + a * b * se!.x + (1 - a) * b * sw!.x;
        out[k + 1] = (1 - a) * (1 - b) * nw!.y + a * (1 - b) * ne!.y + a * b * se!.y + (1 - a) * b * sw!.y;
      }
    }
    nodeCache.set(z, out);
    return out;
  };

  const Layer = L.GridLayer.extend({
    createTile(this: L.GridLayer, coords: L.Coords) {
      const size = this.getTileSize();
      const canvas = document.createElement("canvas");
      canvas.width = size.x;
      canvas.height = size.y;
      const ctx = canvas.getContext("2d");
      if (!ctx) return canvas;
      const ox = coords.x * size.x;
      const oy = coords.y * size.y;
      ctx.beginPath();
      for (const ring of rings(r.clip)) {
        ring.forEach(([lon, lat], i) => {
          const p = map.project(L.latLng(lat!, lon!), coords.z);
          if (i) ctx.lineTo(p.x - ox, p.y - oy);
          else ctx.moveTo(p.x - ox, p.y - oy);
        });
        ctx.closePath();
      }
      ctx.clip("evenodd");
      const n = nodes(coords.z);
      const hatch = r.hatch && hatchPattern(ctx);
      ctx.lineWidth = 1;
      for (let v = 0; v < h; v++) {
        for (let u = 0; u < w; u++) {
          const i = v * w + u;
          if (!r.rgba[i * 4 + 3]) continue;
          const k00 = (v * (w + 1) + u) * 2;
          const k01 = k00 + (w + 1) * 2;
          const xs = [n[k00]! - ox, n[k00 + 2]! - ox, n[k01 + 2]! - ox, n[k01]! - ox];
          const ys = [n[k00 + 1]! - oy, n[k00 + 3]! - oy, n[k01 + 3]! - oy, n[k01 + 1]! - oy];
          if (Math.max(...xs) < -1 || Math.min(...xs) > size.x + 1 || Math.max(...ys) < -1 || Math.min(...ys) > size.y + 1) continue;
          ctx.beginPath();
          ctx.moveTo(xs[0]!, ys[0]!);
          for (let c = 1; c < 4; c++) ctx.lineTo(xs[c]!, ys[c]!);
          ctx.closePath();
          const color = `rgb(${r.rgba[i * 4]},${r.rgba[i * 4 + 1]},${r.rgba[i * 4 + 2]})`;
          ctx.fillStyle = color;
          ctx.fill();
          // A hairline of the same colour closes the seams that antialiasing leaves between neighbouring pixels.
          ctx.strokeStyle = color;
          ctx.stroke();
          if (hatch && r.hatch![i]) {
            ctx.fillStyle = hatch;
            ctx.fill();
          }
        }
      }
      return canvas;
    },
  });
  const bounds = L.latLngBounds([r.corners.nw, r.corners.ne, r.corners.se, r.corners.sw].map(([lon, lat]) => L.latLng(lat, lon)));
  const Grid = Layer as unknown as new (o: L.GridLayerOptions) => L.GridLayer;
  return new Grid({ ...options, bounds, attribution: r.attribution, className: "land-map-raster" });
}
