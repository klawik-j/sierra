/**
 * Index maps computed from Sentinel-2 images of a field.
 *   ndvi: vegetation, from red and near-infrared, 10 m pixels.
 *   ndmi: water in the crop's leaves, from narrow near-infrared (B8A) and short-wave infrared (B11), 20 m pixels.
 */
export const satelliteIndices = ["ndvi", "ndmi"] as const;
export type SatelliteIndex = (typeof satelliteIndices)[number];

/**
 * What the satellite saw at a pixel, from the image's scene classification (SCL), one character per pixel:
 * `0` clear ground or crop, `1` cloud or thin cirrus, `2` cloud shadow or dark area, `3` snow or ice, `4` no data.
 */
export const skyCodes = { clear: "0", cloud: "1", shadow: "2", snow: "3", nodata: "4" } as const;
export type SkyState = keyof typeof skyCodes;
