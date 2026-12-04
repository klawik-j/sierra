import L from "leaflet";
import { useEffect, useRef } from "react";
import type { LonLat } from "@sierra/shared";
import type { MapEditor } from "./LandMap";
import { addCorner, close, insertCorner, moveCorner, select, snapPoint, type CornerRef, type Px, type ShapeState } from "./shapeEditor";

/*
 * Drawing and editing a shape on the Leaflet map: corners are markers a finger can drag (44 px on a touch screen), the
 * middle of each edge adds a corner when tapped or dragged, a tap on the map adds a corner while drawing, and a
 * dropped corner snaps to the parcels' and neighbours' corners and edges. What each action does to the shape is
 * decided in shapeEditor.ts; this file only shows it and reports the gestures.
 */

const COLOR = "#0ea5e9";
const toLatLng = (p: LonLat) => L.latLng(p[1], p[0]);
const toLonLat = (ll: L.LatLng): LonLat => [Math.round(ll.lng * 1e8) / 1e8, Math.round(ll.lat * 1e8) / 1e8];

/** Every edge of a ring as [from, to] corner indexes; a closed ring has one from the last corner to the first. */
function edges(length: number, closed: boolean) {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < length; i++) out.push([i, i + 1]);
  if (closed && length >= 3) out.push([length - 1, 0]);
  return out;
}

/**
 * Shows `editor` on the map while it is given. Returns a ref to the handler of a tap on the map (adds a corner), which
 * the map calls instead of its own `onPick` while editing.
 */
export function useMapEditor(map: L.Map | null, editor: MapEditor | undefined) {
  const latest = useRef(editor);
  latest.current = editor;
  const tap = useRef<((ll: L.LatLng) => void) | null>(null);
  // Only a new shape redraws the handles: a screen re-rendering during a drag (the live area) must not destroy the
  // marker being dragged. Callbacks and the outlines to snap to are read from `latest` when used.
  const shape = editor?.shape;

  useEffect(() => {
    if (!map || !shape) {
      tap.current = null;
      return;
    }
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const handle = touch ? 44 : 26;
    const tolerance = touch ? 18 : 10;
    const group = L.layerGroup().addTo(map);
    const closed = shape.kind === "polygon" && !shape.open;
    const emit = (next: ShapeState) => latest.current?.onChange(next);

    const snap = (ll: L.LatLng): LonLat => {
      const rings: Px[][] = [];
      for (const g of latest.current?.snapTo ?? []) {
        for (const polygon of g.type === "Polygon" ? [g.coordinates] : g.coordinates) {
          for (const ring of polygon) rings.push(ring.map((p) => map.latLngToContainerPoint(L.latLng(p[1]!, p[0]!))));
        }
      }
      const at = map.latLngToContainerPoint(ll);
      const { point, snapped } = snapPoint(at, rings, tolerance);
      return snapped ? toLonLat(map.containerPointToLatLng(L.point(point.x, point.y))) : toLonLat(ll);
    };

    // The shape itself: a filled outline once closed, lines while drawing or for a line.
    const lines = shape.parts.map((rings) => rings.map((ring) => ring.map(toLatLng)));
    // An outline still being drawn shows, faintly, the area it will enclose once closed.
    const filled = shape.kind === "polygon" && (closed || lines.at(-1)!.at(-1)!.length >= 3);
    const outline = filled
      ? L.polygon(lines, { color: COLOR, weight: 3, dashArray: closed ? undefined : "8 6", fillColor: COLOR, fillOpacity: closed ? 0.18 : 0.08, interactive: false })
      : L.polyline(lines.flat(), { color: COLOR, weight: 3, dashArray: shape.kind === "polygon" ? "8 6" : undefined, interactive: false });
    outline.addTo(group);
    const redraw = (parts: LonLat[][][]) => {
      const next = parts.map((rings) => rings.map((ring) => ring.map(toLatLng)));
      if (filled) (outline as L.Polygon).setLatLngs(next);
      else outline.setLatLngs(next.flat());
      latest.current?.onPreview?.(parts);
    };
    const icon = (className: string) => L.divIcon({ className: `land-map-handle ${className}`, html: "<span></span>", iconSize: [handle, handle] });

    shape.parts.forEach((rings, pi) =>
      rings.forEach((ring, ri) => {
        const drawing = shape.open && pi === shape.parts.length - 1 && ri === rings.length - 1;
        ring.forEach((p, i) => {
          const ref: CornerRef = [pi, ri, i];
          const isSelected = !!shape.selected && shape.selected.every((v, k) => v === ref[k]);
          const first = drawing && shape.kind === "polygon" && i === 0 && ring.length >= 3;
          const marker = L.marker(toLatLng(p), { icon: icon(`land-map-corner${isSelected ? " is-selected" : ""}${first ? " is-first" : ""}`), draggable: true, keyboard: false, zIndexOffset: 1000, bubblingMouseEvents: false });
          marker.on("click", (e) => {
            L.DomEvent.stop(e);
            const s = latest.current!.shape;
            emit(first ? close(s) : select(s, ref));
          });
          marker.on("drag", () => {
            const parts = shape.parts.map((rs) => rs.map((r) => [...r]));
            parts[pi]![ri]![i] = toLonLat(marker.getLatLng());
            redraw(parts);
          });
          marker.on("dragend", () => emit(moveCorner(latest.current!.shape, ref, snap(marker.getLatLng()))));
          marker.addTo(group);
        });
        if (drawing && shape.kind === "polygon") return;
        // The middle of every edge: tap to add a corner there, or drag it to where the corner should be.
        for (const [i, j] of edges(ring.length, closed)) {
          const a = ring[i]!;
          const b = ring[j]!;
          const mid = L.marker(L.latLng((a[1] + b[1]) / 2, (a[0] + b[0]) / 2), { icon: icon("land-map-mid"), draggable: true, keyboard: false, bubblingMouseEvents: false });
          mid.on("click", (e) => {
            L.DomEvent.stop(e);
            emit(insertCorner(latest.current!.shape, [pi, ri, i], toLonLat(mid.getLatLng())));
          });
          mid.on("drag", () => {
            const parts = shape.parts.map((rs) => rs.map((r) => [...r]));
            parts[pi]![ri]!.splice(i + 1, 0, toLonLat(mid.getLatLng()));
            redraw(parts);
          });
          mid.on("dragend", () => emit(insertCorner(latest.current!.shape, [pi, ri, i], snap(mid.getLatLng()))));
          mid.addTo(group);
        }
      }),
    );

    tap.current = (ll) => {
      const s = latest.current?.shape;
      if (!s) return;
      emit(s.open ? addCorner(s, snap(ll)) : select(s, null));
    };
    return () => {
      tap.current = null;
      group.remove();
    };
  }, [map, shape]);

  return tap;
}
