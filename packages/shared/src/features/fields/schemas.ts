import { z } from "zod";
import { id, req, text } from "../../core/schemas";
import { exclusionKinds } from "./enums";
import { GEOMETRY_LIMITS } from "./geometry";

/** Full cadastral parcel identifier, built on TERYT codes, e.g. `022602_1.0003.59` or `160910_5.0149.AR_3.833/185`. */
export const PARCEL_TERYT_PATTERN = /^\d{6}_\d\.\d{4}\.(?:AR_\d+\.)?[0-9A-Za-z][0-9A-Za-z/._-]{0,29}$/;

const teryt = text().trim().regex(PARCEL_TERYT_PATTERN);

/**
 * What a farmer knows about a parcel: the precinct (obręb) by name and the parcel number, e.g. "Krzewina" + "134/2".
 * Without a precinct, `number` has to be the full identifier.
 */
export const parcelSearchInput = z
  .object({
    precinct: text()
      .trim()
      .max(80)
      .regex(/^[\p{L}\p{N} .,'’()-]*$/u)
      .nullish()
      .transform((v) => v || null),
    number: text()
      .trim()
      .min(1)
      .max(60)
      .regex(/^[0-9A-Za-z/._-]+$/),
  })
  .superRefine((value, ctx) => {
    if (!value.precinct && !PARCEL_TERYT_PATTERN.test(value.number)) ctx.addIssue({ code: "custom", path: ["precinct"], message: "Precinct name is required unless the number is a full parcel identifier" });
  });

/** A point on the map, WGS84, limited to the area Geoportal covers (Poland). */
export const parcelPointInput = z.object({ lon: z.coerce.number().min(14).max(24.2), lat: z.coerce.number().min(48.9).max(54.9) });

export const parcelTerytInput = z.object({ teryt });

export type ParcelSearchInput = z.input<typeof parcelSearchInput>;

export type ParcelTerytInput = z.input<typeof parcelTerytInput>;

/** A position `[longitude, latitude]` in WGS84 degrees. Where it may lie is checked with the whole shape (`geometryProblem`). */
const lonLat = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
/** A GeoJSON position, as `AreaGeometry` types it (`number[]`). */
const position = z
  .array(z.number())
  .length(2)
  .refine(([lon, lat]) => Math.abs(lon!) <= 180 && Math.abs(lat!) <= 90, "Longitude and latitude in degrees");
const ring = z.array(position).min(4).max(GEOMETRY_LIMITS.maxPoints);
const polygon = z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1).max(200) });
const multiPolygon = z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(z.array(ring).min(1).max(200)).min(1).max(200) });

/** An outline as GeoJSON; the shape itself (inside Poland, not crossing itself, size) is checked by `geometryProblem`. */
export const areaGeometryInput = z.discriminatedUnion("type", [polygon, multiPolygon]);

/** A field's outline drawn or edited by hand. */
export const fieldBoundaryInput = z.object({ boundary: areaGeometryInput });

/** A line drawn on the map, `[longitude, latitude]` positions. */
const drawnLine = z.array(lonLat).min(1).max(500);

/**
 * Cuts a field along a line. `names` names the pieces in the order `splitArea` gives them (largest first); the piece
 * at `keep` stays the field itself, with its history, tickets and photos, the others become new fields.
 */
export const fieldSplitInput = z.object({
  line: drawnLine.min(2),
  names: z.array(req(120)).min(2).max(20),
  keep: z.number().int().min(0).max(19).default(0),
});

/** Joins neighbouring fields into one: the first stays, with its history, and gets the joined outline; the others are deleted. */
export const fieldMergeInput = z.object({
  fieldIds: z.array(id).min(2).max(20),
  name: req(120).nullish().transform((v) => v ?? null),
});

/** An area of a field that is not treated: a drawn shape, or a strip `widthM` metres to each side of a drawn line. */
export const exclusionInput = z
  .object({
    name: req(80),
    kind: z.enum(exclusionKinds),
    geometry: areaGeometryInput.nullish().transform((v) => v ?? null),
    line: drawnLine.nullish().transform((v) => v ?? null),
    widthM: z.number().min(0.5).max(500).nullish().transform((v) => v ?? null),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "area" && !v.geometry) ctx.addIssue({ code: "custom", path: ["geometry"], message: "Draw the area" });
    if (v.kind === "buffer" && !v.line) ctx.addIssue({ code: "custom", path: ["line"], message: "Draw the line the strip runs along" });
    if (v.kind === "buffer" && v.widthM === null) ctx.addIssue({ code: "custom", path: ["widthM"], message: "Width in metres is required" });
  });

export type FieldBoundaryInput = z.input<typeof fieldBoundaryInput>;
export type FieldSplitInput = z.input<typeof fieldSplitInput>;
export type FieldMergeInput = z.input<typeof fieldMergeInput>;
export type ExclusionInput = z.input<typeof exclusionInput>;
