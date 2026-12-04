import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./land-map.css";
import { Layers, LocateFixed } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "../../core/i18n";
import { useToast } from "../../core/toast";
import type { LandMapProps, MapShape } from "./LandMap";
import { useMapEditor } from "./LandMapEditor";
import { rasterLayer } from "./LandMapRaster";
import { cx } from "../../core/ui";

/*
 * Leaflet implementation of LandMap. Everything specific to the map library and to the tile services is in this file.
 *
 * Tiles are loaded by the browser straight from GUGiK's services (they allow it; no key, no fee):
 *   - aerial photos: GUGiK orthophoto WMTS, web-mercator grid, zoom 0–19;
 *   - map with names: the OpenStreetMap base map that GUGiK renders and serves itself (WMTS, the same grid, zoom 0–19).
 *     Its terms forbid only harvesting (collecting tiles automatically); the data is OpenStreetMap's, under the ODbL,
 *     so the map credits OpenStreetMap as well as GUGiK. GUGiK's own topographic maps come only in the Polish grid
 *     (EPSG:2180), which this map does not use;
 *   - parcel boundaries and soil class contours: the KIEG WMS. It draws them only when zoomed in
 *     (scale 1:10 000 or closer, which is zoom 17 here), as thin lines without labels.
 * A screen's own data (a satellite index map) is drawn by LandMapRaster.ts in a pane between the tiles and the outlines.
 * A shape being drawn or edited is shown by LandMapEditor.ts.
 */
const ORTHO =
  "https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTOFOTOMAPA&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=EPSG:3857&TILEMATRIX=EPSG:3857:{z}&TILEROW={y}&TILECOL={x}";
/** `{zz}`: this service names its zoom levels with two digits ("07"). */
const STREET =
  "https://mapy.geoportal.gov.pl/wss/ext/OSM/BaseMap/service?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=osm_3857&STYLE=default&FORMAT=image/png&TILEMATRIXSET=GLOBAL_WEBMERCATOR&TILEMATRIX={zz}&TILEROW={y}&TILECOL={x}";
const KIEG = "https://integracja.gugik.gov.pl/cgi-bin/KrajowaIntegracjaEwidencjiGruntow";
const OVERLAY_MIN_ZOOM = 17;
/** From further out than this an aerial photo is a blur without a single name on it; the street map is shown instead. */
const AERIAL_MIN_ZOOM = 12;
const MAX_ZOOM = 21;
const RASTER_PANE = "landMapRaster";
const POLAND = L.latLngBounds([49.0, 14.1], [54.9, 24.2]);

/** Leaflet fills a placeholder of the address from an option of the same name, calling it when it is a function. */
const streetOptions = (attribution: string): L.TileLayerOptions & { zz: (tile: { z: number }) => string } => ({
  maxNativeZoom: 19,
  maxZoom: MAX_ZOOM,
  attribution,
  zz: ({ z }) => String(z).padStart(2, "0"),
});

type Base = "ortho" | "street";
interface Prefs {
  base: Base;
  parcels: boolean;
  soil: boolean;
}
const PREFS_KEY = "sierra.map";
function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return { base: saved.base === "street" ? "street" : "ortho", parcels: saved.parcels !== false, soil: saved.soil === true };
  } catch {
    return { base: "ortho", parcels: true, soil: false };
  }
}

/** Outlines have to read on dark soil, green crops and a pale street map alike; over a data layer they are not filled. */
function styleOf(tone: MapShape["tone"], selected: boolean, base: Base | null, overData: boolean, fill?: string): L.PathOptions {
  if (tone === "field" && fill) return { color: selected ? (base === "street" ? "#1c2420" : "#ffffff") : fill, weight: selected ? 4 : 2, fillColor: fill, fillOpacity: overData ? 0 : selected ? 0.65 : 0.3 };
  if (tone === "preview") return { color: "#38bdf8", weight: 3, fillColor: "#38bdf8", fillOpacity: 0.3 };
  if (tone === "exclusion") return { color: "#f97316", weight: 2, dashArray: "4 3", fillColor: "#f97316", fillOpacity: overData ? 0 : 0.35 };
  if (tone === "lpis") {
    const color = fill ?? "#38bdf8";
    return { color: selected ? (base === "street" ? "#1c2420" : "#ffffff") : color, weight: selected ? 4 : 2.5, dashArray: "7 5", fillColor: color, fillOpacity: overData ? 0 : selected ? 0.45 : 0.2 };
  }
  if (tone === "parcel") return { color: base === "street" ? "#1c2420" : "#ffffff", weight: 1.5, opacity: 0.9, dashArray: "5 4", fill: false };
  const color = base === "street" ? "#b3261e" : "#ffd84d";
  return { color, weight: selected ? 4 : 2.5, fillColor: color, fillOpacity: overData ? 0 : selected ? 0.32 : 0.12 };
}
const drawOrder: Record<MapShape["tone"], number> = { parcel: 0, field: 1, lpis: 2, exclusion: 3, preview: 4 };

export default function LandMapLeaflet({ shapes, dataLayers, raster, fitKey, fitIds, selectedId, onShapeClick, onPick, editor, zoomHint, interaction = "page", className }: LandMapProps) {
  const t = useT();
  const toast = useToast();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<Record<Base | "parcels" | "soil", L.TileLayer> | null>(null);
  const drawn = useRef<L.FeatureGroup | null>(null);
  const [mapReady, setMapReady] = useState<L.Map | null>(null);
  const byId = useRef(new Map<string, L.GeoJSON>());
  /** Labels of the shapes drawn now. Kept here, not looked up in the page: a removed label stays there while it fades out. */
  const labels = useRef<HTMLElement[]>([]);
  const tidyLabels = useRef(() => {});
  const [prefs, setPrefs] = useState(loadPrefs);
  // Someone who has just switched a layer on is looking for its lines too.
  const [layersTouched, setLayersTouched] = useState(false);
  // Unknown until the view has been fitted, so that no tiles are fetched for a place the map is about to leave.
  const [zoom, setZoom] = useState<number | null>(null);
  const [panel, setPanel] = useState(false);
  const [twoFingers, setTwoFingers] = useState(false);

  // Handlers change on every render of the parent; the map listens once and reads the latest.
  const handlers = useRef({ onPick, onShapeClick, locateFailed: () => toast.push(t("map.locateFailed"), "error") });
  const fitTo = useRef(fitIds);
  fitTo.current = fitIds;
  handlers.current = { onPick, onShapeClick, locateFailed: () => toast.push(t("map.locateFailed"), "error") };
  const clickable = !!onShapeClick;
  const editorTap = useMapEditor(mapReady, editor);
  const base: Base | null = zoom === null ? null : zoom < AERIAL_MIN_ZOOM ? "street" : prefs.base;

  useEffect(() => {
    const el = container.current!;
    const inPage = interaction === "page";
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const m = L.map(el, {
      minZoom: 5,
      maxZoom: MAX_ZOOM,
      maxBounds: POLAND.pad(0.4),
      // In a scrolling page one finger has to scroll the page; two fingers still move and zoom the map.
      dragging: !(inPage && touch),
      scrollWheelZoom: !inPage,
    });
    m.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>');
    const gugik = '<a href="https://www.geoportal.gov.pl" target="_blank" rel="noreferrer">GUGiK</a>';
    const overlay = (layers: string) => L.tileLayer.wms(KIEG, { layers, format: "image/png", transparent: true, version: "1.3.0", tileSize: 512, minZoom: OVERLAY_MIN_ZOOM, maxZoom: MAX_ZOOM, attribution: `KIEG © ${gugik}` });
    tiles.current = {
      ortho: L.tileLayer(ORTHO, { maxNativeZoom: 19, maxZoom: MAX_ZOOM, attribution: `Ortofotomapa © ${gugik}` }),
      street: L.tileLayer(STREET, streetOptions(`© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>, ${gugik}`)),
      parcels: overlay("dzialki,numery_dzialek"),
      soil: overlay("kontury"),
    };
    drawn.current = L.featureGroup().addTo(m);
    m.createPane(RASTER_PANE).style.zIndex = "350";
    m.fitBounds(POLAND, { animate: false });

    m.on("zoomend", () => setZoom(m.getZoom()));

    // Seen from far away, labels of neighbouring shapes land on top of each other. One of them gives way:
    // the highlighted shape keeps its label, then the parcel being looked at, then the rest in the order drawn.
    let tidyTimer = 0;
    const rank = (label: Element) => (label.classList.contains("land-map-label-selected") ? 0 : label.classList.contains("land-map-label-preview") ? 1 : 2);
    tidyLabels.current = () => {
      window.clearTimeout(tidyTimer);
      // Deferred, so that it measures the labels where the map has put them for the new view.
      tidyTimer = window.setTimeout(() => {
        const kept: DOMRect[] = [];
        for (const label of [...labels.current].sort((a, b) => rank(a) - rank(b))) {
          label.style.visibility = "";
          const box = label.getBoundingClientRect();
          if (kept.some((k) => box.left < k.right && box.right > k.left && box.top < k.bottom && box.bottom > k.top)) label.style.visibility = "hidden";
          else kept.push(box);
        }
      }, 0);
    };
    m.on("moveend", () => tidyLabels.current());
    m.on("click", (e) => (editorTap.current ? editorTap.current(e.latlng) : handlers.current.onPick?.({ lon: e.latlng.lng, lat: e.latlng.lat })));
    let here: L.CircleMarker | null = null;
    m.on("locationfound", (e) => {
      here?.remove();
      here = L.circleMarker(e.latlng, { radius: 7, color: "#ffffff", weight: 2, fillColor: "#1d5fa8", fillOpacity: 1, interactive: false }).addTo(m);
    });
    m.on("locationerror", () => handlers.current.locateFailed());

    const enableWheel = () => m.scrollWheelZoom.enable();
    const disableWheel = () => m.scrollWheelZoom.disable();
    let hintTimer = 0;
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      setTwoFingers(true);
      window.clearTimeout(hintTimer);
      hintTimer = window.setTimeout(() => setTwoFingers(false), 1200);
    };
    if (inPage) {
      el.addEventListener("focus", enableWheel);
      el.addEventListener("blur", disableWheel);
      if (touch) el.addEventListener("touchmove", onTouchMove, { passive: true });
    }
    // The map does not notice its box changing (a dialog opening, a tab switching, the phone rotating).
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(el);
    map.current = m;
    setMapReady(m);
    return () => {
      setMapReady(null);
      window.clearTimeout(hintTimer);
      window.clearTimeout(tidyTimer);
      tidyLabels.current = () => {};
      labels.current = [];
      resize.disconnect();
      el.removeEventListener("focus", enableWheel);
      el.removeEventListener("blur", disableWheel);
      el.removeEventListener("touchmove", onTouchMove);
      m.remove();
      map.current = null;
      tiles.current = null;
      drawn.current = null;
    };
    // `editorTap` is a ref and never changes.
  }, [interaction, editorTap]);

  useEffect(() => {
    const m = map.current;
    const layer = tiles.current;
    if (!m || !layer) return;
    const show = (l: L.TileLayer, on: boolean) => (on ? l.addTo(m) : l.remove());
    show(layer.ortho, base === "ortho");
    show(layer.street, base === "street");
    show(layer.parcels, prefs.parcels);
    show(layer.soil, prefs.soil);
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  }, [prefs, base, interaction]);

  useEffect(() => {
    const group = drawn.current;
    if (!group) return;
    group.clearLayers();
    byId.current.clear();
    labels.current = [];
    for (const shape of [...shapes].sort((a, b) => drawOrder[a.tone] - drawOrder[b.tone])) {
      const interactive = clickable && (shape.tone === "field" || shape.tone === "lpis");
      const selected = shape.id === selectedId || !!shape.selected;
      const layer = L.geoJSON(shape.geometry, { style: styleOf(shape.tone, selected, base, !!raster, shape.color), interactive });
      if (interactive) {
        layer.on("click", (e) => {
          L.DomEvent.stop(e);
          handlers.current.onShapeClick?.(shape.id);
        });
      }
      // A field seen from far away is a few pixels wide; its label is the part a finger can hit.
      if (shape.label) {
        const className = cx("land-map-label", shape.tone === "preview" && "land-map-label-preview", selected && "land-map-label-selected");
        layer.bindTooltip(shape.label, { permanent: true, direction: "center", className, interactive });
      }
      group.addLayer(layer);
      byId.current.set(shape.id, layer);
      const label = layer.getTooltip()?.getElement();
      if (label) labels.current.push(label);
    }
    tidyLabels.current();
  }, [shapes, selectedId, base, clickable, interaction, raster]);

  useEffect(() => {
    if (!mapReady || !raster) return;
    const layer = rasterLayer(mapReady, raster, { pane: RASTER_PANE, maxZoom: MAX_ZOOM, opacity: 0.85 }).addTo(mapReady);
    return () => {
      layer.remove();
    };
  }, [mapReady, raster]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const wanted = (fitTo.current ?? []).map((id) => byId.current.get(id)).filter((l): l is L.GeoJSON => !!l);
    const bounds = wanted.length ? L.featureGroup(wanted).getBounds() : drawn.current?.getBounds();
    if (bounds?.isValid()) m.fitBounds(bounds, { padding: [28, 28], maxZoom: 18, animate: false });
    setZoom(m.getZoom());
    // Shapes are read through the layers drawn by the effect above; only `fitKey` decides when the view moves.
  }, [fitKey, interaction]);

  const set = (patch: Partial<Prefs>) => {
    setLayersTouched(true);
    setPrefs((p) => ({ ...p, ...patch }));
  };
  const tooFarOut = (prefs.parcels || prefs.soil) && zoom !== null && zoom < OVERLAY_MIN_ZOOM && (zoomHint || layersTouched);
  const controlClass = "flex size-tap items-center justify-center rounded-control border border-line bg-surface text-fg shadow-pop hover:bg-surface-2";
  const rowClass = "flex min-h-tap cursor-pointer items-center gap-2.5 rounded-control px-2 text-sm font-semibold hover:bg-surface-2";

  return (
    <div className={cx("land-map relative isolate overflow-hidden rounded-card border border-line bg-surface-2", className)}>
      <div ref={container} className="absolute inset-0" />
      <div className="pointer-events-none absolute bottom-2 right-2 top-2 z-[1000] flex flex-col items-end gap-2 [&>*]:pointer-events-auto">
        <button type="button" className={cx(controlClass, "shrink-0")} aria-label={t("map.layers")} title={t("map.layers")} aria-expanded={panel} onClick={() => setPanel((v) => !v)}>
          <Layers size={19} aria-hidden />
        </button>
        {panel && (
          <div className="min-h-0 w-60 overflow-y-auto overscroll-contain rounded-card border border-line bg-surface p-1.5 shadow-pop">
            {dataLayers && (
              <>
                <p className="px-2 pb-0.5 pt-1.5 text-xs font-bold uppercase tracking-wide text-muted">{dataLayers.title}</p>
                {[{ id: null, label: dataLayers.offLabel }, ...dataLayers.options].map((o) => (
                  <label key={o.id ?? "off"} className={rowClass}>
                    <input type="radio" name="land-map-data" className="size-4 accent-primary" checked={dataLayers.value === o.id} onChange={() => dataLayers.onChange(o.id)} />
                    {o.label}
                  </label>
                ))}
                <div className="my-1 border-t border-line" />
              </>
            )}
            {(["ortho", "street"] as const).map((base) => (
              <label key={base} className={rowClass}>
                <input type="radio" name="land-map-base" className="size-4 accent-primary" checked={prefs.base === base} onChange={() => set({ base })} />
                {t(`map.${base}`)}
              </label>
            ))}
            <div className="my-1 border-t border-line" />
            <label className={rowClass}>
              <input type="checkbox" className="size-4 accent-primary" checked={prefs.parcels} onChange={(e) => set({ parcels: e.target.checked })} />
              {t("map.parcels")}
            </label>
            <label className={rowClass}>
              <input type="checkbox" className="size-4 accent-primary" checked={prefs.soil} onChange={(e) => set({ soil: e.target.checked })} />
              {t("map.soil")}
            </label>
          </div>
        )}
        {!panel && (
          <button type="button" className={controlClass} aria-label={t("map.locate")} title={t("map.locate")} onClick={() => map.current?.locate({ setView: true, maxZoom: 17, enableHighAccuracy: true })}>
            <LocateFixed size={19} aria-hidden />
          </button>
        )}
      </div>
      {(twoFingers || tooFarOut) && (
        <p role="status" className="pointer-events-none absolute inset-x-0 bottom-7 z-[1000] mx-auto w-fit max-w-[90%] rounded-full bg-fg/85 px-3 py-1.5 text-center text-xs font-bold text-bg">
          {twoFingers ? t("map.twoFingers") : t("map.zoomIn")}
        </p>
      )}
    </div>
  );
}
