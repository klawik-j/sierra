# Satellite layers: vegetation and crop moisture

Two index maps from Sentinel-2 images on a field's map, view only: **vegetation (NDVI)** and **crop moisture (NDMI)**. They show where in a field the crop is stronger or weaker, and how that changed over the season. This is step 5 of the plan in [docs/FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md); the findings from building it are in its section 11.

## Code

Feature folder: `satellite`. The map component it draws on belongs to `fields` (see [fields.md](fields.md)).

| Where | Holds |
|---|---|
| `packages/shared/src/features/satellite/` | `enums.ts` (`satelliteIndices`, `skyCodes`), `types.ts` (`SatelliteDatesDto`, `SatelliteDateDto`, `SatelliteGridDto`, `SatelliteLayerDto`, `SatelliteStatsDto`, `SatelliteImageDto`), `rules.ts` (`satelliteWindow()`, thresholds, `SCENE_ID_PATTERN`), `contract.ts` |
| `apps/api/src/features/satellite/` | `routes.ts` (endpoints, the cache in the database, checking dates within a time budget), `stac.ts` (Earth Search client: search, the offset rule, one entry per pass, in-memory cache), `grid.ts` (UTM projection with `proj4`, the field's window on an image, pixels inside the outline, grid corners), `raster.ts` (reads windows of the cloud-optimised GeoTIFFs with `geotiff`, scene classification, NDVI and NDMI, statistics), `limit.ts` (how many reads run at once, shared runs, failures) |
| `apps/api/src/db/schema.ts` | `satelliteImages` and the `SatelliteSource` type; migration `0007_satellite_images.sql` |
| `apps/web/src/features/satellite/` | `useSatellite.ts` (state: which index, season, date, scale, tapped point; builds the `MapRaster`), `SatellitePanel.tsx` (under the map: index switch, season and crop, dates, legend, scale, value under a tap, explanation, credit; `SatelliteNoOutline`), `colors.ts` (colour ramps, ranges, `colorize()`, `pixelAt()`), `queries.ts`, `pl.ts`, `en.ts` |
| `apps/web/src/features/fields/` | `FieldLand.tsx` puts the layers on the field's map; `LandMap.tsx` (`MapRaster`, `MapDataLayers`), `LandMapRaster.ts` (draws the grid as map tiles), `LandMapLeaflet.tsx` (the layer control group, the raster pane) |
| `e2e/satellite.mjs` | Stand-in for the catalogue and the image bucket in browser tests |

New npm dependencies of the API: `geotiff` (MIT) and `proj4` (MIT).

## Where the images come from

- **Catalogue:** Earth Search by Element 84 (`STAC_URL`, default `https://earth-search.aws.element84.com/v1`), collection `sentinel-2-l2a`. Free, no key, no account. `POST /search` with the field's bounding box, the season's days, `eo:cloud_cover < 95` (the whole 110 km tile), newest first, 100 a page.
- **Images:** cloud-optimised GeoTIFFs on AWS's public bucket `sentinel-cogs` (us-west-2). Bands used: `red` (B04) and `nir` (B08) at 10 m; `nir08` (B8A), `swir16` (B11) and `scl` (scene classification) at 20 m. The server asks for byte ranges: the header and the internal 1024 px tiles under the field.
- **Only the server** reads them. The browser gets the computed values (a few KB per field and date), never the images, so a phone on mobile data downloads little. The bucket does allow cross-origin reads, so a browser-side reader is possible later, at about 5 MB per date and device.
- **The offset (important).** From processing baseline 04.00 (January 2022) ESA adds 1000 to every pixel. Earth Search removes it again when it converts a file and marks this with `earthsearch:boa_offset_applied: true`; its `raster:bands` still say `offset: -0.1`, which must **not** be applied on top. `offsetOf()` in `stac.ts`: 0 when the flag is true, 1000 for baseline 04.00 or later without it, 0 before. Checked pixel by pixel: every Earth Search value is exactly 1000 below the original ESA file (Microsoft Planetary Computer's copy) of the same pass, and NDVI from both agrees to four decimals.
- **One entry per pass:** the same satellite, tile and day processed twice keeps the newest processing baseline. An image that does not cover the whole field's bounding box (edge of a swath) is left out. A field near a tile edge can be on two tiles; each is its own entry and the clearer one is used for the date.
- **Licence:** the Copernicus Sentinel data legal notice: free use, and for modified data the notice "Contains modified Copernicus Sentinel data [year]". The panel and the map's credit line show it with the image's year.

## How it works

- **Season window:** `satelliteWindow(season)` = 1 August of the year before to 31 October of the harvest year, never past today. Neighbouring seasons share August to October. The web starts on the current work season (`currentSeason()` from fieldwork) and offers the five before it.
- **The field on the image:** `fieldGrid()` projects the outline into the image's UTM zone, takes its box with 20 m around it on the image's 20 m lines (so the 10 m grid is exactly twice the 20 m one), and marks which pixels have their centre inside the outline. At most 300 × 300 pixels of 10 m (3 km a side); larger fields answer `too_large`. Fewer than 4 pixels inside: `too_small`.
- **Checking dates for cloud:** the scene classification (SCL) of each candidate image is read for the field only (one small tile, about 200 KB). Clear: SCL 4–7 (vegetation, soil, water, unclassified). Hidden: cloud and cirrus (8–10), shadow and dark area (2, 3), snow (11), no data (0, 1). `clearPct` is the share of the field's 10 m pixels whose 20 m class is clear. A date is offered when at least 50% is clear, marked partly cloudy below 90%. The tile's own cloud figure says little about one field: tiles at 1% cloud had the field fully clouded, tiles at 82% had it clear.
- **Progressively, newest first:** a `GET` of the dates checks for up to `SATELLITE_CHECK_BUDGET_MS` (5 s), three at a time, then answers with the rest as `pending`; the web asks again every 1.5 s while anything is pending and shows the newest usable date as soon as there is one. A date whose pass is at least 90% clear is settled and its other passes are not read. Every result is stored, so each image is checked once per field outline. An image that fails twice is left alone for 15 minutes (`failed`).
- **An image of a date:** the first `GET` of a date reads the five bands (about 5 MB for a 6 ha field) and computes NDVI = (B08 − B04)/(B08 + B04) at 10 m and NDMI = (B8A − B11)/(B8A + B11) at 20 m; a pixel without a clear view has no value. The result is stored in the row and served from there afterwards.
- **What is stored:** `satellite_images`, one row per field, outline and pass: `sceneId`, `date`, `clearPct`, `source` (band addresses, UTM zone, grid origin, offset, tile cloud), and once opened `layers` (both `SatelliteLayerDto`s). About 14 KB of JSON per opened date for a 6 ha field. Nothing is stored in S3.
- **Outline changes:** each row carries `shapeKey`, a hash of the outline it was made for. Rows of another outline are deleted on the next dates request, and an image of an old outline answers 404, so a changed or hand-drawn outline never shows a stale picture. Deleting the field removes nothing (soft delete), but its endpoints answer 404.
- **Server limits:** one image computed at a time server-wide (4 more may wait, beyond that 503 `satellite_busy`), three cloud checks at a time, concurrent requests for the same image share one read. A rate limit per client: `SATELLITE_RATE_LIMIT` (120 a minute).

## API

Both under `/api/o/:orgId`, for every member who can see the field (no capability beyond membership). A field of another farm, a deleted field or an asset that is not a field answers 404.

| Method and path | Notes |
|---|---|
| `GET /fields/:id/satellite?season=2027` | `SatelliteDatesDto`: `status` (`ok`, `no_outline`, `too_large`, `too_small`), the window, usable `dates` newest first with `clearPct`, and counts of `cloudy`, `pending` and `failed` dates. Without `season`, the current work season |
| `GET /fields/:id/satellite/:sceneId` | `SatelliteImageDto`: `ndvi` and `ndmi` layers. Only a pass the dates list has checked for this field and outline; others answer 404, so the server never reads an address a client chose |

Errors: `satellite_unavailable` (502, the catalogue or the bucket did not answer), `satellite_busy` (503).

## The values, for later steps

A `SatelliteLayerDto` is the layer as numbers on a known grid: `grid` gives the UTM zone (`epsg`), the north-west corner (`x`, `y`, metres), the pixel size (10 or 20 m) and the size; `values` are row-major from the north-west, rounded to 0.001, `null` where hidden; `sky` says why per pixel (`skyCodes`); `inside` marks the pixels whose centre is in the outline; `stats` are over those. `grid.corners` gives the four outer corners in WGS84, enough to place the grid on a web map to within 30 cm over 3 km. Step 7 (fertilizing zones) can read a field's layer for a date from the endpoint or the `satellite_images.layers` column, and resample it to its own grid.

## Web

- **Turning it on:** the field's map layer control has a group "Zdjęcia satelitarne" at the top: Wyłączone, Wegetacja (NDVI), Wilgotność roślin (NDMI). The choice and the scale are remembered on the device (`localStorage` `sierra.satellite`). The map's other choices are unchanged.
- **The panel** under the map: a switch between the two indices and a close button; the season and that season's crop on the field; the dates as chips, newest first, partly cloudy ones with a cloud icon; how many dates were left out for cloud; the image's date and satellite; the legend (colour bar with three numbers, "słabiej / bujniej" or "suszej / wilgotniej"); the scale switch; the field average; the share of the field hidden by cloud; the value under the last tap on the map; "Jak czytać tę mapę?" with what the index means; the Copernicus credit.
- **Scales** (`colors.ts`): "Zakres pola" (default) stretches the colours between the field's own 2nd and 98th percentile on that date, at least 0.1 wide, to show differences inside the field; "Stała skala" uses NDVI 0 to 0.9 and NDMI −0.2 to 0.5 for comparing dates and fields. Ramps: red–yellow–green for NDVI, brown–blue for NDMI. Hidden pixels are grey and hatched.
- **Drawing:** `LandMapRaster.ts` draws each pixel as a quadrilateral from the grid's corners, per map tile at the map's zoom, clipped to the outline, at 85% opacity. The UTM grid is turned up to two degrees against the map's north; it is drawn turned.
- **States:** no outline ("Mapy satelitarne … pojawią się, gdy pole będzie miało granice z działek"), too large, too small, too small for NDMI's 20 m pixels, fewer than 20 pixels (warning about edges), no usable date in the season (with "Poprzedni sezon"), the season not started, the service down, busy.

## Tests

API: `apps/api/test/satellite.test.ts` (dates, the cache, the time budget, seasons, no outline, too large, both layers with a pixel checked by hand from the recorded bands, partly cloudy, employees, other farms, unknown images, outline change, deleted field, service failures), `satellite-raster.test.ts` (the offset rule with the Planetary Computer comparison, scene classification, statistics, the window and inside pixels, corner placement against `proj4`, catalogue entries, limits). They never reach the network: `satellite-fake.ts` answers `fetch` with the files in `apps/api/test/satellite-fixtures/` (see its README). Web logic: `apps/web/test/satellite.test.ts`. In the browser: `e2e/satellite.spec.ts`, against `e2e/satellite.mjs`.

## Not built

A chart of the field's average through the season (it needs every date's bands read, about 5 MB each); a true-colour image of the date; layers on the map of all fields; a background job that keeps images up to date (everything is on demand). Soil test and yield maps, fertilizing zones and tractor export are steps 6 and 7, on hold.
