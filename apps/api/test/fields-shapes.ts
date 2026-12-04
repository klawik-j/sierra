import type { AreaGeometry } from "@sierra/shared";

/** Metres in degrees of longitude and latitude near Gniezno (52.5° N), close enough for test shapes. */
export const M_LON = 1 / 67_800;
export const M_LAT = 1 / 111_260;

/** A rectangle `w` × `h` metres with its south-west corner at the point, near Gniezno. */
export function rect(west: number, south: number, w: number, h: number): AreaGeometry {
  const dx = w * M_LON;
  const dy = h * M_LAT;
  return {
    type: "Polygon",
    coordinates: [
      [
        [west, south],
        [west + dx, south],
        [west + dx, south + dy],
        [west, south + dy],
        [west, south],
      ],
    ],
  };
}
