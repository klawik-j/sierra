import { useSyncExternalStore } from "react";
import { currentSeason } from "../fieldwork";

/*
 * The season the rotation grid, its map and the fields map are showing, shared by all of them while the app is open:
 * picking 2025 on the grid colours the fields map by 2025 too. Whether the fields map is coloured is remembered on the
 * device.
 */

const KEY = "sierra.rotation";

interface Prefs {
  season: number | null;
  /** The fields map is coloured by crop. */
  colorMap: boolean;
}

const listeners = new Set<() => void>();

function read(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>;
    return { season: null, colorMap: saved.colorMap === true };
  } catch {
    return { season: null, colorMap: false };
  }
}

let prefs = read();

function write(next: Partial<Prefs>) {
  prefs = { ...prefs, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify({ colorMap: prefs.colorMap }));
  } catch {
    // Private mode: remembered for this visit only.
  }
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The shared season (default: the one the farm works towards today) and its setter. */
export function useRotationSeason(): [number, (season: number) => void] {
  const saved = useSyncExternalStore(subscribe, () => prefs.season);
  return [saved ?? currentSeason(), (season) => write({ season })];
}

/** Whether the fields map is coloured by the shared season's crops. */
export function useColorMap(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => prefs.colorMap);
  return [on, (colorMap) => write({ colorMap })];
}
