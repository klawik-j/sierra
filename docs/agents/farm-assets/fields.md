# Fields, parcels and the map

Land the farm works, with boundaries and areas from the national land register. A field is an **asset** of kind `field` (see [machines-and-buildings.md](machines-and-buildings.md)), so tickets, notes, photos, documents, contacts and history work as for the other kinds. What makes it a field is its land: the cadastral parcels (działki ewidencyjne) it lies on, imported from Geoportal, and its own outline.

This is step 1 of the plan in [docs/FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md). Seasons, crops, treatments and yields (step 2) hang on the field asset: see [crops-and-treatments.md](crops-and-treatments.md). Satellite layers on the field's map (step 5): see [satellite.md](satellite.md).

## Code

Feature folder: `fields`. The `field` kind, its types and `usableAreaHa` belong to `assets`.

| Where | Holds |
|---|---|
| `packages/shared/src/features/fields/` | `enums.ts` (`parcelAreaSources`, `fieldBoundarySources`), `schemas.ts` (`PARCEL_TERYT_PATTERN`, `parcelSearchInput`, `parcelPointInput`, `parcelTerytInput`), `types.ts` (`AreaGeometry`, `ParcelRefDto`, `ParcelLookupDto`, `ParcelDto`, `FieldDto`, `FieldDetailDto`), `contract.ts` |
| `packages/shared/src/features/assets/` | `field` in `assetKinds` and `assetTypes` (`arable`, `meadow`, `pasture`, `orchard`, `forest`, `other`); `usableAreaHa` in `assetDetailsInput` |
| `apps/api/src/features/fields/` | `routes.ts` (endpoints), `land.ts` (saving parcels, rebuilding a field's outline, building the DTOs; `recordFields()` gives the records feature fields with their parcels, deleted ones included), `geoportal.ts` (ULDK and KIEG client: cache, request budget, parsing), `geo.ts` (WKT to GeoJSON, area on the ellipsoid, point in polygon, interior point, merging outlines) |
| `apps/api/src/db/seed-parcels.ts` | Real parcels near Gniezno saved with the seed, so seeding works offline |
| `apps/web/src/features/fields/` | `FieldsPage.tsx` (`/fields`: list and map), `FieldLand.tsx` (the land section of a field's asset page), `AddParcelDialog.tsx` (by number or on the map; also `ParcelFacts`), `LandMap.tsx` (the map component, loads `LandMapLeaflet.tsx` lazily; `BoundaryShape` draws an outline without a map; the `MapRaster` and `MapDataLayers` types), `LandMapRaster.ts` (draws a `MapRaster` as Leaflet tiles), `land-map.css`, `queries.ts` (`useFields()`, `useField()`) |
| `apps/web/src/features/assets/` | `kinds.tsx` (`assetKindMeta`: list path, navigation label and icons per kind; `AssetKindTabs`), field icons in `assetIcons.ts`; `AssetPage.tsx` and `AssetForm.tsx` show the field parts |
| `e2e/geoportal.mjs` | Stand-in for ULDK and KIEG that the browser tests' server talks to |

## Data

| Table | Notes |
|---|---|
| `fields` | One row per field asset (`assetId` is the key): `boundary` (GeoJSON, WGS84), `boundarySource` (`parcels` or `manual`), `boundaryAreaHa`, `areaHaAtDeletion` (the area to calculate with when the field was deleted; null while live) |
| `parcels` | One row per parcel and farm (unique `orgId` + `teryt`): `number`, `precinct`, `commune`, `county`, `voivodeship`, `geometry` (GeoJSON), `areaHa`, `areaSource` (`registry` or `computed`), `computedAreaHa`, `soilClasses` (JSON list), `fetchedAt` |
| `field_parcels` | Which parcels a field lies on; many to many |

- **Geometry** is GeoJSON in WGS84 with positions `[longitude, latitude]`, in JSON columns. No database extension: PGlite and PostgreSQL behave the same.
- **A field's outline is not its parcels.** With `boundarySource = parcels` it is their merged outline (`@turf/union`), rebuilt whenever a parcel is added, removed or refreshed. `manual` is reserved for an outline drawn by hand; `rebuildBoundary()` leaves it alone. Nothing sets it yet.
- **A parcel on two fields** is one row with two links. It leaves the farm when its last field lets go of it.
- **A deleted field** (assets are soft-deleted, and nothing restores one yet) keeps its row in `fields`, its links in `field_parcels` and the parcels behind them, exactly as they were: that is the field's history, and what a restore would bring back. Everything else treats those links as gone. The parcels are on no live field (`otherFieldIds`, the lists and the map only know live fields), a parcel that only a deleted field held is added to another field like a new one (the same row, filled again from Geoportal), such a parcel does not count as the farm's neighbourhood in a search, and adding or refreshing a parcel rebuilds the outlines of live fields only. A query that reads `parcels` or `field_parcels` for anything the user sees must join `assets` and skip deleted ones. Deleting a field saves its area to calculate with in `areaHaAtDeletion` (`saveAreaAtDeletion`, run by `assets` through `onAssetDelete`), and past economics reports use that, so its figures stay as they were even when its parcels are later reused and refreshed (see [economics.md](economics.md)). Migration `0006` saved it for fields deleted before then, from what they kept.
- **Areas.** `areaHa` is the registered area when the land register (KIEG) gives one (`areaSource = registry`), otherwise the area computed from the boundary (`computed`). `computedAreaHa` is always the computed one. A field's `areaHa` (the one to calculate with) is `usableAreaHa` from the asset's details if set, else the sum of its parcels, else its outline's area; `areaBasis` says which.
- **Area maths** are on the WGS84 ellipsoid (`areaM2()` in `geo.ts`), within about 0.01% of the national grid. Do not switch to `@turf/area`: it assumes a sphere and reads 0.4% low in Poland.
- `soilClasses` are the land use and soil class contour codes the register lists for the parcel (`RIIIb`, `ŁIV`, `W/RIVa`, ...). The register does not give the area of each.

## API

All under `/api/o/:orgId`. Reading is open to every member; everything that asks Geoportal or changes parcels needs `assets.manage`. The field itself is created, edited and deleted through `/assets` with `kind: "field"`.

| Method and path | Notes |
|---|---|
| `GET /fields` | `FieldDto` per field asset: outline, areas, soil classes |
| `GET /fields/:id` | `FieldDetailDto`: adds the parcels, each with `otherFieldIds` (other fields on the same parcel). 404 for an asset that is not a field |
| `GET /geoportal/parcels?precinct&number` | Candidates as `ParcelRefDto[]`. Without `precinct`, `number` must be a full identifier. Parcels in the precinct, commune, county or voivodeship of the farm's live fields come first |
| `GET /geoportal/parcel?teryt` | One parcel with boundary, area and soil classes (`ParcelLookupDto`); `registry` is `ok`, `no_data` or `unavailable` |
| `GET /geoportal/parcel-at?lon&lat` | The parcel under a point; the point must be in Poland |
| `POST /fields/:id/parcels` | `{ teryt }`. Boundary and area come from Geoportal (cached from the preview), never from the request. Adding a parcel twice does nothing. Logs `parcelAdded` on the field |
| `POST /fields/:id/parcels/:parcelId/refresh` | Asks both services again, skipping the cache; answers `{ ok, registry }` |
| `DELETE /fields/:id/parcels/:parcelId` | Takes it off the field; logs `parcelRemoved` |

Errors: `parcel_not_found` (404), `geoportal_unavailable` (502, ULDK did not answer), `geoportal_busy` (429, our ULDK budget is used up), `too_many_parcels` (400, 200 per field). The Geoportal routes have their own rate limit per client, `GEOPORTAL_RATE_LIMIT` (default 60 a minute).

## Geoportal (GUGiK)

Two free public services, no key. Only the API server calls them; the browser loads map tiles only.

- **ULDK** (`ULDK_URL`, default `https://uldk.gugik.gov.pl/`) finds parcels: `GetParcelById`, `GetParcelByIdOrNr` ("Krzewina 134": the whole precinct name with Polish letters, any case; may return many), `GetParcelByXY`. Plain-text answers, always HTTP 200: a status line (`0`, a count, or `-1 …` for nothing found), then rows separated by `|`. `parseUldk()` reads them.
- **KIEG** (`KIEG_URL`) is a WMS; `GetFeatureInfo` at a point inside the parcel gives the registered area and the contour codes. WMS 1.3.0 with EPSG:4326 takes the box **latitude first**. Answers about another parcel than the one asked for are ignored. Some counties publish the parcel without figures (`no_data`). KIEG waits 8 s, then the area falls back to the computed one (`unavailable`), and the user can refresh the parcel later.
- **Cache**: in memory, 24 h for boundaries and register data, 1 h for searches. A preview followed by "add" asks ULDK once.
- **Budget**: ULDK allows 200 requests a minute by day, 40 at night, 10 000 a day per IP. We stop at 150, 30 and 8000 so one farm cannot get the server blocked. `ULDK_REQUESTS_PER_MINUTE` replaces these once GUGiK has whitelisted the server's IP (the browser tests set it too).
- **Terms**: KIEG forbids harvesting (automatic collection of its answers). Ask it only about a parcel a user is looking at or adding; do not add a job that refreshes parcels in bulk. ULDK and KIEG data must be credited to GUGiK; the parcel list and the map attribution do that.
- **Map tiles** all come from GUGiK, free and without a key, loaded by the browser. Aerial photos: the orthophoto WMTS (`mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution`). Map with names: the OpenStreetMap base map GUGiK renders and serves (`mapy.geoportal.gov.pl/wss/ext/OSM/BaseMap/service`, WMTS layer `osm_3857`, web-mercator, zoom 0 to 19, zoom levels named with two digits). Its capabilities document sets the terms: no fee, no restriction on use except harvesting (collecting tiles automatically), and the data stays under OpenStreetMap's ODbL, so the map credits "© OpenStreetMap" with a link to `openstreetmap.org/copyright`, and GUGiK. Do not prefetch or cache tiles in bulk, and do not go back to `tile.openstreetmap.org`, whose usage policy does not cover an app like this. GUGiK's own topographic maps (BDOT10k, BDOO, the raster topographic map) are published only in the Polish grid EPSG:2180, which Leaflet's web-mercator map cannot show without changing the projection of the whole map.

## Web

- `/fields` (in the sidebar, under More on a phone, and in the phone's asset tabs) lists fields with their outline, area and soil classes, next to a map of all fields on a desktop and as a list/map switch on a phone. Pointing at a field in the list or tapping it on the map selects it. "Koloruj pola wg upraw" colours the map by each field's crop in a season, with a legend (`useCropColoring` of `rotation`, see [rotation.md](rotation.md)).
- A field's asset page puts `FieldLand` first, then its crops and treatments by season (`FieldSeasons`, see [crops-and-treatments.md](crops-and-treatments.md)): map with the outline and parcels, the area to calculate with and the parcels' area (marked when any of it is computed), soil classes, and the parcel list with refresh and remove.
- `AddParcelDialog` searches by precinct and number (a pick list when the name is ambiguous) or takes a tap on the map, previews the parcel and adds it. It stays open, because a field often lies on several parcels. The map opens on the field's parcels as they are when the map is shown (or on the farm's other fields). The answer to a tap is shown under the map, and on a phone over it with a close button, so it never hides the parcels beneath for good.
- Fields have no condition: `AssetForm` hides the status and asks for the usable area instead.
- **The map** is `LandMap`: GeoJSON shapes in, taps out. Leaflet and the tile addresses are only in `LandMapLeaflet.tsx` and `LandMapRaster.ts`. A screen can add its own layers: `dataLayers` puts a group of choices (at most one on) at the top of the layer control, and `raster` draws a grid of coloured pixels clipped to an outline, in a pane between the tiles and the outlines. The raster's pixels are placed from the grid's four corners in WGS84 and drawn per map tile at the map's own zoom, so a grid in another projection (UTM for satellite images) lands where it belongs; outlines are not filled while a raster is on. The satellite layers use both; soil test and yield maps can use the same props. Base map: GUGiK aerial photos (WMTS), or the map with names (OpenStreetMap as served by GUGiK, see Geoportal above), which is also used when zoomed out too far for photos to help. Overlays from KIEG: parcel boundaries and soil class contours, drawn only from zoom 17. Layer choices are remembered in `localStorage` (`sierra.map`). Inside a scrolling page one finger scrolls the page and two move the map. A field shape may carry its own `color` (filled with it; fieldwork colours fields by crop) and `selected` (several highlighted at once, as the treatment form's field picker does); `selectedId` highlights one. Labels that would overlap give way, the selected shapes' last. On the phone and tablet layout every control of these screens is at least 44 px: the map's own buttons and Leaflet's zoom buttons (`land-map.css`), and small buttons and switches carry `tapHeight` and `tapHeightOptions` from `core/ui`.

## Tests

API: `apps/api/test/fields.test.ts` (routes, areas, shared parcels, permissions, other farms), `fields-deleted.test.ts` (what a deleted field's parcels still are and are not; its area and figures in a past report, on deleting it and after its parcel is reused, and the area the migration saved), `fields-geoportal.test.ts` (the ULDK and KIEG client: parsing, cache, fallbacks, budget), `fields-geometry.test.ts` (area, outlines, interior point). They never reach the network: `fields-geoportal-fake.ts` answers `fetch` with responses recorded from the live services in `apps/api/test/fields-fixtures/`. Input rules: `packages/shared/test/fields-schemas.test.ts`. Icons: `apps/web/test/assets-icons.test.ts`. Seed: `apps/api/test/cli.test.ts`. In the browser: `e2e/fields.spec.ts`, against the stand-in in `e2e/geoportal.mjs`; it refuses map tiles, so no test depends on the internet, and checks which tile service is asked, its credit, and the size of the controls on a phone.

## Not built

Drawing or editing a field's outline, splitting a parcel between fields by area, the area of each soil class (needs the county WFS services), and everything after step 2 in [docs/FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md).
