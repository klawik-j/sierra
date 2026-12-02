import type { SatelliteIndex } from "./enums";

/** A date with a usable image of the field. */
export interface SatelliteDateDto {
  /** Earth Search item id, e.g. `S2B_33UXU_20260827_0_L2A`. */
  sceneId: string;
  /** YYYY-MM-DD, the day the satellite passed (around 10:00 UTC over Poland). */
  date: string;
  /** Percent of the field's pixels the satellite saw clearly: no cloud, shadow, snow or missing data. */
  clearPct: number;
}

/**
 * Sentinel-2 dates of one field in one season. Dates are checked against the field's own pixels a few at a time;
 * while `pending` is above 0 the client asks again and more dates come in, newest first.
 */
export interface SatelliteDatesDto {
  /** `no_outline`: the field has no outline to clip to. `too_large`: bigger than the server reads in one go. `too_small`: under 4 pixels of 10 m. */
  status: "ok" | "no_outline" | "too_large" | "too_small";
  season: number;
  /** The days searched, YYYY-MM-DD: from 1 August before the harvest year to 31 October of it, never past today. */
  from: string;
  to: string;
  /** Usable dates (at least half of the field seen clearly), newest first. */
  dates: SatelliteDateDto[];
  /** Dates checked and left out: cloud, shadow or snow over more than half the field. */
  cloudy: number;
  /** Dates not checked yet. */
  pending: number;
  /** Dates that could not be read just now; they are tried again on a later visit. */
  failed: number;
}

/**
 * A grid of square pixels in the image's UTM zone. Row 0 is the northern edge, column 0 the western one.
 * The pixel at column `c`, row `r` spans x `x + c * size` to `x + (c + 1) * size` and y `y - (r + 1) * size` to `y - r * size`.
 */
export interface SatelliteGridDto {
  /** EPSG code of the UTM zone: 32633 or 32634 for Poland. */
  epsg: number;
  /** West and north edge of the grid, metres. */
  x: number;
  y: number;
  /** Pixel size, metres: 10 or 20. */
  size: number;
  width: number;
  height: number;
  /** The grid's outer corners in WGS84 `[longitude, latitude]`, so a client can place it without a projection library. */
  corners: { nw: [number, number]; ne: [number, number]; se: [number, number]; sw: [number, number] };
}

export interface SatelliteStatsDto {
  /** Pixels whose centre lies inside the field's outline. */
  pixels: number;
  /** Of those, the ones seen clearly; the other figures are over these. */
  clear: number;
  mean: number | null;
  min: number | null;
  max: number | null;
  /** 2nd and 98th percentile: the field's own range without the odd stray pixel. */
  p2: number | null;
  p98: number | null;
}

/** One index on one date for one field: the values on their grid, ready to draw or to combine with other layers. */
export interface SatelliteLayerDto {
  index: SatelliteIndex;
  grid: SatelliteGridDto;
  /** Row-major from the north-west, rounded to 0.001; null where the view was not clear. */
  values: (number | null)[];
  /** One `skyCodes` character per pixel. */
  sky: string;
  /** One character per pixel: `1` when its centre lies inside the field's outline, else `0`. Pixels outside are kept as surroundings. */
  inside: string;
  stats: SatelliteStatsDto;
}

export interface SatelliteImageDto {
  sceneId: string;
  date: string;
  /** "Sentinel-2A", "Sentinel-2B", "Sentinel-2C". */
  satellite: string;
  clearPct: number;
  ndvi: SatelliteLayerDto;
  ndmi: SatelliteLayerDto;
}
