import { useMemo, useState } from "react";
import { satelliteIndices, type FieldDetailDto, type SatelliteIndex } from "@sierra/shared";
import type { MapDataLayers, MapRaster } from "../fields";
import { currentSeason } from "../fieldwork";
import { useT } from "../../core/i18n";
import { colorize, pixelAt, rangeOf, type SatelliteScale } from "./colors";
import { useSatelliteDates, useSatelliteImage } from "./queries";

interface Prefs {
  index: SatelliteIndex | null;
  scale: SatelliteScale;
}
const PREFS_KEY = "sierra.satellite";
function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
    return { index: satelliteIndices.includes(saved.index as SatelliteIndex) ? saved.index! : null, scale: saved.scale === "fixed" ? "fixed" : "field" };
  } catch {
    return { index: null, scale: "field" };
  }
}

/**
 * State of the satellite layers on a field's map: which index is on (remembered on this device), the season, the date
 * (the newest usable one unless the user picked another), the colour scale and the point last tapped.
 */
export function useSatellite(fieldId: string, land: FieldDetailDto | undefined) {
  const t = useT();
  const [prefs, setPrefsState] = useState(loadPrefs);
  const [season, setSeasonState] = useState(currentSeason);
  const [picked, setPicked] = useState<string | null>(null);
  const [point, setPoint] = useState<{ lon: number; lat: number } | null>(null);
  const boundary = land?.boundary ?? null;
  const on = !!prefs.index && !!boundary;

  const setPrefs = (patch: Partial<Prefs>) =>
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });
  const setSeason = (s: number) => {
    setSeasonState(s);
    setPicked(null);
    setPoint(null);
  };

  const dates = useSatelliteDates(fieldId, season, on);
  const list = dates.data?.dates ?? [];
  const sceneId = (picked && list.some((d) => d.sceneId === picked) ? picked : list[0]?.sceneId) ?? null;
  const image = useSatelliteImage(fieldId, on ? sceneId : null);
  const layer = on && image.data ? image.data[prefs.index!] : null;
  const range = useMemo(() => (layer ? rangeOf(layer, prefs.scale) : null), [layer, prefs.scale]);
  const year = image.data?.date.slice(0, 4);

  const raster = useMemo<MapRaster | null>(() => {
    if (!layer || !range || !boundary) return null;
    const { rgba, hatch } = colorize(layer, range);
    const { width, height, corners } = layer.grid;
    return { key: `${image.data!.sceneId}:${layer.index}:${prefs.scale}`, width, height, corners, rgba, hatch, clip: boundary, attribution: t("satellite.attribution", { year: year! }) };
  }, [layer, range, boundary, image.data, prefs.scale, t, year]);

  const dataLayers: MapDataLayers = {
    title: t("satellite.layers"),
    offLabel: t("satellite.off"),
    options: satelliteIndices.map((id) => ({ id, label: t(`satellite.index.${id}`) })),
    value: prefs.index,
    onChange: (id) => {
      setPrefs({ index: id as SatelliteIndex | null });
      setPoint(null);
    },
  };

  const pointValue = layer && point ? (() => {
    const i = pixelAt(layer, point.lon, point.lat);
    return i === null || layer.inside[i] !== "1" ? { outside: true as const } : { value: layer.values[i] ?? null, sky: layer.sky[i]! };
  })() : null;

  return {
    on,
    boundary,
    prefs,
    setPrefs,
    season,
    setSeason,
    dates,
    sceneId,
    pick: (id: string) => {
      setPicked(id);
      setPoint(null);
    },
    image,
    layer,
    range,
    raster,
    dataLayers,
    pointValue,
    onPick: on ? setPoint : undefined,
  };
}

export type SatelliteState = ReturnType<typeof useSatellite>;
