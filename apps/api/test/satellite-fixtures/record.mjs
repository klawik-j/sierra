// Records the satellite fixtures from the live services: `node apps/api/test/satellite-fixtures/record.mjs`.
// Reaches the internet; the tests never run it. See README.md in this folder for what it writes and why.
import { Buffer } from "node:buffer";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fromUrl, writeArrayBuffer } from "geotiff";

const { fetch } = globalThis;

const here = path.dirname(fileURLToPath(import.meta.url));
const STAC = "https://earth-search.aws.element84.com/v1";

// The window recorded, in 10 m pixels of tile 33UXU: Goślinowo 64 and 69 with about 200 m around them. Both even,
// so that the 20 m bands start on the same corner.
const COL = 7726;
const ROW = 7206;
const WIDTH = 74;
const HEIGHT = 82;

// Scenes whose bands are recorded: all five bands when the field is clear enough to be shown, else the classification only.
const scenes = {
  S2B_33UXU_20261202_0_L2A: "scl",
  S2A_33UXU_20261202_1_L2A: "scl",
  S2A_33UXU_20261129_0_L2A: "all",
  S2C_33UXU_20261120_0_L2A: "scl",
  S2B_33UXU_20260827_0_L2A: "all",
  S2A_33UXU_20260801_0_L2A: "all",
};
const files = { red: "B04", nir: "B08", nir08: "B8A", swir16: "B11", scl: "SCL" };
const keep = ["datetime", "eo:cloud_cover", "proj:epsg", "s2:processing_baseline", "earthsearch:boa_offset_applied"];

const items = [];
for (const [id, which] of Object.entries(scenes)) {
  const item = await (await fetch(`${STAC}/collections/sentinel-2-l2a/items/${id}`)).json();
  const [, , ox, , , oy] = item.assets.red["proj:transform"];
  const x = ox + COL * 10;
  const y = oy - ROW * 10;
  const assets = {};
  for (const [band, file] of Object.entries(files)) {
    const href = item.assets[band].href;
    assets[band] = { href };
    if (band !== "scl" && which !== "all") continue;
    const image = await (await fromUrl(href)).getImage();
    const size = image.getResolution()[0];
    const k = size / 10;
    const [data] = await image.readRasters({ window: [COL / k, ROW / k, (COL + WIDTH) / k, (ROW + HEIGHT) / k] });
    const tiff = writeArrayBuffer(data, {
      width: WIDTH / k,
      height: HEIGHT / k,
      ModelPixelScale: [size, size, 0],
      ModelTiepoint: [0, 0, 0, x, y, 0],
      ProjectedCSTypeGeoKey: item.properties["proj:epsg"],
      GTModelTypeGeoKey: 1,
      GTRasterTypeGeoKey: 1,
      BitsPerSample: [band === "scl" ? 8 : 16],
      SampleFormat: [1],
    });
    writeFileSync(path.join(here, `${id}-${file}.tif`), Buffer.from(tiff));
  }
  // The fixture's image starts at the recorded window, so its grid is described from there.
  assets.red["proj:transform"] = [10, 0, x, 0, -10, y];
  items.push({ id, geometry: item.geometry, properties: Object.fromEntries(keep.map((k) => [k, item.properties[k]])), assets });
  console.log(id, "recorded");
}
mkdirSync(here, { recursive: true });
writeFileSync(path.join(here, "stac-items.json"), JSON.stringify(items, null, 1) + "\n");
