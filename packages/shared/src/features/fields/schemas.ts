import { z } from "zod";
import { text } from "../../core/schemas";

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
