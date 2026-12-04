import { lazy, Suspense } from "react";
import type { AreaGeometry, LonLat } from "@sierra/shared";
import { cx, Skeleton } from "../../core/ui";
import type { ShapeState } from "./shapeEditor";

/*
 * The app's map of land. Screens use this component and plain GeoJSON only; the map library (Leaflet) and the
 * tile services are named in LandMapLeaflet.tsx and nowhere else, and load only when a map is shown.
 */

export interface MapShape {
  id: string;
  geometry: AreaGeometry;
  /**
   * `field`: a field's outline. `parcel`: a cadastral parcel inside it. `preview`: a parcel being looked at, not saved
   * yet, or a shape being worked out. `exclusion`: an area of a field that is not treated. `lpis`: an agricultural
   * parcel of the area-aid application (dashed, in `color` when given); tappable like a field.
   */
  tone: "field" | "parcel" | "preview" | "exclusion" | "lpis";
  /** Shown on the shape. */
  label?: string;
  /** A field filled with its own colour (what it grows) instead of the map's outline colour. */
  color?: string;
  /** Highlighted, as one of several picked (see also `selectedId`). */
  selected?: boolean;
}

/**
 * A grid of coloured pixels drawn over the base map, for index maps and later soil or yield maps. Its pixels are
 * quadrilaterals placed from the grid's four corners, so a grid in any projection lands where it belongs.
 */
export interface MapRaster {
  /** Changes whenever the picture does. */
  key: string;
  width: number;
  height: number;
  /** The grid's outer corners, WGS84 `[longitude, latitude]`. */
  corners: { nw: [number, number]; ne: [number, number]; se: [number, number]; sw: [number, number] };
  /** RGBA per pixel, row-major from the north-west; alpha 0 is not drawn. */
  rgba: Uint8ClampedArray;
  /** 1 where the pixel is drawn hatched (no value there). */
  hatch?: Uint8Array;
  /** Drawn only inside this outline. */
  clip: AreaGeometry;
  /** Credit line the map shows while the raster is on. */
  attribution: string;
}

/** A group of layers a screen offers in the map's layer control, at most one of them on. */
export interface MapDataLayers {
  title: string;
  offLabel: string;
  options: { id: string; label: string }[];
  value: string | null;
  onChange: (id: string | null) => void;
}

/** A shape being drawn or edited on the map (see shapeEditor.ts). */
export interface MapEditor {
  shape: ShapeState;
  /** Outlines a dropped corner snaps to: the parcels, the neighbouring fields. */
  snapTo?: AreaGeometry[];
  onChange: (next: ShapeState) => void;
  /** The shape while a corner is being dragged, before it is dropped, for a live area. */
  onPreview?: (parts: LonLat[][][]) => void;
}

export interface LandMapProps {
  shapes: MapShape[];
  dataLayers?: MapDataLayers;
  raster?: MapRaster | null;
  /** The view moves to fit the shapes when the map opens and whenever this value changes. */
  fitKey?: string;
  /** Shapes to fit the view to; all of them when not given. The others are still drawn, as surroundings. */
  fitIds?: string[];
  /** Highlighted shape. */
  selectedId?: string | null;
  onShapeClick?: (id: string) => void;
  /** Tap on the map outside clickable shapes; coordinates in WGS84. Not called while `editor` is given. */
  onPick?: (point: { lon: number; lat: number }) => void;
  /** A shape the user draws or edits: corners to drag, edges to add corners on, taps to draw. */
  editor?: MapEditor;
  /** The user is here to find a parcel: say "zoom in" while the map is too far out for parcel lines to be drawn. */
  zoomHint?: boolean;
  /**
   * `page`: the map sits in a scrolling page — one finger scrolls the page, two move the map, and the mouse wheel
   * zooms only after a click on the map. `full`: the map owns its gestures (a dialog or a screen of its own).
   */
  interaction?: "page" | "full";
  className?: string;
}

const Impl = lazy(() => import("./LandMapLeaflet"));

export function LandMap(props: LandMapProps) {
  return (
    <Suspense fallback={<Skeleton className={cx("rounded-card", props.className)} />}>
      <Impl {...props} />
    </Suspense>
  );
}

/**
 * Outline of an area as a small picture — no map tiles, so it is cheap enough for every card in a list.
 */
export function BoundaryShape({ geometry, className }: { geometry: AreaGeometry; className?: string }) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const points = polygons.flatMap((rings) => rings[0] ?? []);
  if (!points.length) return null;
  const lats = points.map((p) => p[1]!);
  const south = Math.min(...lats);
  const north = Math.max(...lats);
  // A degree of longitude is shorter than a degree of latitude by the cosine of the latitude.
  const k = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const xs = points.map((p) => p[0]! * k);
  const west = Math.min(...xs);
  const size = Math.max(Math.max(...xs) - west, north - south) || 1;
  const pad = 8;
  const scale = (100 - 2 * pad) / size;
  const offsetX = (100 - (Math.max(...xs) - west) * scale) / 2;
  const offsetY = (100 - (north - south) * scale) / 2;
  const d = polygons
    .flatMap((rings) => rings)
    .map((ring) => `M${ring.map((p) => `${(offsetX + (p[0]! * k - west) * scale).toFixed(1)} ${(offsetY + (north - p[1]!) * scale).toFixed(1)}`).join("L")}Z`)
    .join("");
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <path d={d} fillRule="evenodd" className="fill-primary/25 stroke-primary" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
