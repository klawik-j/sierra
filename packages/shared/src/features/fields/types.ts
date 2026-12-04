import type { ExclusionKind, FieldBoundarySource, ParcelAreaSource } from "./enums";

/** Boundary of a piece of land as GeoJSON in WGS84; positions are `[longitude, latitude]`. */
export type AreaGeometry = { type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] };

/** A cadastral parcel (działka ewidencyjna) as identified by Geoportal. */
export interface ParcelRefDto {
  /** Full identifier, built on TERYT codes: commune, precinct, parcel number, e.g. `022602_1.0003.59`. */
  teryt: string;
  number: string;
  precinct: string | null;
  commune: string | null;
  county: string | null;
  voivodeship: string | null;
}

export interface ParcelDataDto extends ParcelRefDto {
  geometry: AreaGeometry;
  /** Hectares: the registered area when the land register has one, otherwise `computedAreaHa`. */
  areaHa: number;
  areaSource: ParcelAreaSource;
  /** Hectares, measured from the boundary. Usually within about 1% of the registered area, but not the legal figure. */
  computedAreaHa: number;
  /** Land use and soil quality class contours on the parcel as the register lists them, e.g. `["RIIIb", "RIVa", "W"]`. */
  soilClasses: string[];
}

/**
 * A parcel looked up in Geoportal, not saved yet. `registry` tells why the area may be computed:
 * the land register has no figures for it (`no_data`) or could not be reached just now (`unavailable`).
 */
export interface ParcelLookupDto extends ParcelDataDto {
  registry: "ok" | "no_data" | "unavailable";
}

/** A parcel saved in the farm and linked to a field. */
export interface ParcelDto extends ParcelDataDto {
  id: string;
  /** When the data was last taken from Geoportal. */
  fetchedAt: string;
  /** Other fields (asset ids) lying on the same parcel. */
  otherFieldIds: string[];
}

/** The land side of a field asset; the asset itself (name, type, tickets, photos) is an `AssetDto`. */
export interface FieldDto {
  assetId: string;
  /** The field's own outline. It may differ from the parcels it lies on: drawn or edited by hand when `boundarySource` is `manual`. */
  boundary: AreaGeometry | null;
  boundarySource: FieldBoundarySource;
  /** Hectares, measured from `boundary`. */
  boundaryAreaHa: number | null;
  parcelCount: number;
  /** Hectares: sum of the parcels' areas; null without parcels. */
  parcelsAreaHa: number | null;
  /** True when every parcel's area comes from the land register. */
  parcelsAreaOfficial: boolean;
  /**
   * Hectares to calculate with: the usable area if set; else, for an outline drawn by hand, its area; else the
   * parcels' area, else the boundary area.
   */
  areaHa: number | null;
  areaBasis: "usable" | "parcels" | "boundary" | null;
  /** Distinct class contours across the parcels. */
  soilClasses: string[];
  /** Identifiers of the parcels, e.g. `022602_1.0003.59`. */
  parcelTeryts: string[];
  /**
   * The area to calculate with that earlier seasons keep: saved for each past season with records when the field's land
   * changed, so its figures stay as they were. Other seasons use `areaHa` (`fieldAreaIn`).
   */
  pastAreas: { season: number; areaHa: number }[];
  /** Hectares of the outline in excluded areas (not treated); 0 without any. */
  excludedAreaHa: number;
  /** Hectares that are treated: `areaHa` less `excludedAreaHa`; null without an area. */
  treatableAreaHa: number | null;
  exclusionCount: number;
}

/** An area of a field that is not treated (a strip along water, a pond, a pole). */
export interface FieldExclusionDto {
  id: string;
  name: string;
  kind: ExclusionKind;
  /** The area as drawn, or the strip worked out from `line` and `widthM`. */
  geometry: AreaGeometry;
  line: [number, number][] | null;
  widthM: number | null;
  /** Hectares of it inside the field's outline. */
  areaHa: number;
}

export interface FieldDetailDto extends FieldDto {
  parcels: ParcelDto[];
  exclusions: FieldExclusionDto[];
}
