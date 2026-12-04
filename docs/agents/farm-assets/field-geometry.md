# Field geometry: drawing, splitting, merging, excluded areas, export

Phase B feature 2. A field's outline drawn or edited by hand on the aerial map, a field split along a drawn line or merged with its neighbours, areas inside a field that are not treated (a buffer strip by water, a pond, a pole) and the treated area they leave, and the farm's field shapes exported as GeoJSON, KML and Shapefile. The land itself (parcels, outlines from parcels, areas, the map) is in [fields.md](fields.md); this file is the part that changes shapes. Product rules: FR-F10 to FR-F15 in [docs/REQUIREMENTS.md](../../REQUIREMENTS.md) §4.12.

## Code

Feature folder: `fields` (see the code table in [fields.md](fields.md)). The pieces that are about geometry:

| Where | Holds |
|---|---|
| `packages/shared/src/features/fields/geometry.ts` | No library: `areaM2`/`areaHa`, `tidyGeometry`, `selfIntersects`, `geometryProblem` (`GEOMETRY_LIMITS`, `POLAND_BOUNDS`, `geometryProblems`), `orientRing`, `polygonsOf`, `metresPerDegree`, `fieldAreaIn` |
| `packages/shared/src/features/fields/geometry-ops.ts` | With polyclip-ts: `unionAreas`, `intersectAreas`, `subtractAreas`, `areasTouch`, `areasConnected`, `excludedAreaHa`, `bufferLine`, `splitArea`, `GeometryError`. Imported only by the API and by the web app's lazily loaded editor, so the clipping library stays out of the main bundle |
| `apps/api/src/features/fields/geometry-routes.ts` | The endpoints below |
| `apps/api/src/features/fields/history.ts` | `freezePastAreas`, `pastAreasOf`, `currentSeason`; `freezeFields` in `land.ts` calls it with the fields' areas now |
| `apps/web/src/features/fields/` | `FieldGeometryPage.tsx` (route `/fields/:fieldId/:tool`, loads `GeometryEditor.tsx` lazily), `GeometryEditor.tsx` (tools `boundary`, `exclusion`), `SplitMergeTools.tsx` (`split`, `merge`), `EditorParts.tsx`, `shapeEditor.ts` (the shape being drawn, undo, `snapPoint`), `LandMapEditor.ts` (the shape on the Leaflet map), `FieldExclusions.tsx`, `ExportFieldsDialog.tsx` (loaded on demand) and `exportShapes.ts` |

Leaflet stays in `LandMapLeaflet.tsx`, `LandMapRaster.ts` and `LandMapEditor.ts`; a screen passes `editor` (a `MapEditor`: the `ShapeState`, outlines to snap to, `onChange`, `onPreview`) to `LandMap`.

## Data

`fields.boundarySource = manual` for a drawn or edited outline; `field_exclusions` (`name`, `kind` `area` or `buffer`, `geometry`, `line`, `widthM`); `field_season_areas` (`fieldId`, `season`, `areaHa`). Migration `0012_field_geometry.sql`.

- **What an outline may be** (`geometryProblem`, the same on the web and in the API): every position inside Poland (`POLAND_BOUNDS`), no edge crossing another and no corner on another edge of its ring (holes may touch the outline at a corner), at most 5000 positions, 0.01 ha to 2000 ha for a field and from 1 m² for an excluded area. The API tidies a shape before checking it (`tidyGeometry`: positions rounded to about a millimetre, repeats dropped, rings closed and turned the RFC 7946 way) and answers the problem as the error code.
- **Maths**: areas on the WGS84 ellipsoid (`areaM2`). Cutting, joining and buffers are planar on longitude and latitude, which over a field is straight enough. A buffer is built in a local metric plane: a rectangle along each segment and a circle of 32 corners (sized to the true circle's area) at each point, joined.
- **Treated area**: `FieldDto.excludedAreaHa` is the union of the excluded areas clipped to the outline (overlaps count once, parts outside not at all); `treatableAreaHa` = `areaHa` − `excludedAreaHa`. Worked out when the DTO is built, so a redrawn outline changes it at once.

## Past seasons keep their area

One current outline per field (decided with the client on 4 Dec 2026), but no figure of an earlier season may move when the land changes. Before any change of a field's area to calculate with (outline drawn, edited or reset, parcel added, removed or refreshed, usable area edited through `PATCH /assets/:id` via `onAssetUpdate`, split, merge), `freezeFields()` saves the area it has now into `field_season_areas` for every season before the current one (`workSeason` of today) in which the field has crops, treatments, yields, costs or revenues and none saved yet. A season saved once keeps its area for good; the current season and later ones follow the change; a field without an area saves nothing (a past season with no area takes the first one the field gets). Readers ask for the season: `fieldAreas(orgId, ids, season)` (economics), `recordFields(orgId, ids, season)` (the field card), and on the web `fieldAreaIn(land, season)` with `FieldDto.pastAreas` (the rotation grid, its hectares per crop, planned totals and GAEC/eco-scheme checks, the crops page, the yield and treatment forms' default areas). A deleted field's saved seasons win over `areaHaAtDeletion`. Records that store their own area (treatments, yields, a crop's own area) never change.

## API

All under `/api/o/:orgId`, `assets.manage` (owner, admin); employees and other members read the results through `GET /fields` and `GET /fields/:id` (`exclusions` in the detail).

| Method and path | Notes |
|---|---|
| `PUT /fields/:id/boundary` | `{ boundary }`: Polygon or MultiPolygon drawn by hand; `boundarySource` becomes `manual`. Logs `boundaryDrawn` |
| `DELETE /fields/:id/boundary` | Back to the parcels' merged outline; `no_parcels` (400) without parcels. Logs `boundaryReset` |
| `POST /fields/:id/split` | `{ line, names, keep }`: cuts the outline along the line (`splitArea`: its ends are carried on until clear of the field; pieces largest first, equal ones west to east). `names` names every piece in that order (another count: 409 `split_changed`); the piece at `keep` (default 0) stays this field, the others become new fields of the same type. Answers `{ ids }` in the order of `names`. See "Split and merge" |
| `POST /fields/merge` | `{ fieldIds, name? }`: the first field stays and gets the union; the fields must form one piece of land (`fields_not_adjacent`). Answers `{ id }` |
| `POST /fields/:id/exclusions` | `{ name, kind, geometry }` for a drawn area, `{ name, kind: "buffer", line, widthM }` for a strip `widthM` metres to each side of a line (one point: a circle). It must overlap the field (`exclusion_outside`); 100 per field (`too_many_exclusions`). Logs `exclusionAdded` |
| `PUT /fields/:id/exclusions/:exclusionId`, `DELETE ...` | Replace or remove one; the delete logs `exclusionRemoved` |

Errors: `boundary_outside_poland`, `boundary_self_intersects`, `boundary_too_small`, `boundary_too_large`, `boundary_too_complex`, `field_no_boundary`, `split_line_misses`, `split_line_invalid`, `split_piece_too_small`, `geometry_failed` (all 400); `no_parcels`, `split_changed` (409), `fields_not_adjacent`, `exclusion_outside`, `too_many_exclusions`. Each has an `err.<code>` text.

## Split and merge

- **Split**: the field keeps the piece at `keep` with its identity (history, tickets, photos, notes, contacts, records of every season), its outline becomes that piece (`manual`), its usable area is cleared (it described the whole field) and its past seasons keep the whole area. Each other piece is a new field of the same type and parent, with copies of the crops of the current and later seasons (crop, variety, role, planned yield; a crop's own area shrinks by the piece's share of the area, as it does on the kept piece). Records already made (treatments, yields, costs, revenues) stay with the field they were made on. Each piece gets the parcels that lie on it by more than 1 m² (a parcel crossed by the line goes to both), and the excluded areas that overlap it; the field lets go of the parcels and excluded areas not on its piece. Logs `fieldSplit` on the field and `splitFrom` on each new one.
- **Merge**: the first field stays and gets the union as its outline (`parcels` again when every merged field was made of whole parcels, else `manual`), all the parcels and copies of the excluded areas; its usable area becomes the sum when every field had one, else none; its past seasons keep their area. The others are deleted exactly as a deleted field is (their records, parcels and area at deletion stay, see above), logged `mergedInto`; their crops and plans of seasons ahead stay with them. Logs `fieldMerged` on the one that stays.

## Web

- **The geometry tools** are one lazily loaded page, `/fields/:fieldId/:tool` with `boundary`, `exclusion` (`?id=` edits one), `split`, `merge`: the map large (beside the controls on a desktop, above them on a phone), the live area while drawing and dragging, what would stop saving (the same `geometryProblem` as the API), undo, remove corner, close outline, start over, and for the boundary "from the parcels' outline". The exclusion tool takes a name and either a strip (width, with 3/5/10/20 m chips, 20 m to start with) along a drawn line or a drawn area, and shows the area excluded and the treated area left. The split tool colours and labels the pieces as they will be cut, with a name for each and which one stays this field. The merge tool lists the farm's other fields, neighbours first, tickable there or on the map, and shows the joined outline and area. Only owners and admins reach them.
- **Drawing** (`LandMapEditor.ts` with `shapeEditor.ts`, written for this app instead of a drawing library): a tap on the map adds a corner; tapping the first corner (larger, green) or "close outline" closes it; corners are markers dragged by finger or mouse (44 px targets on a touch screen, 26 px with a mouse); the dot in the middle of each edge adds a corner when tapped or dragged; tapping a corner selects it for removal; a dropped or tapped corner snaps to the nearest corner, else edge, of the parcels and the neighbouring fields (or, for an excluded area or a cut, the field's outline) within 18 px on touch, 10 px with a mouse. While a corner is dragged the shape and the live area follow it; the change is one undo step when it is dropped.
- **Export** (`ExportFieldsDialog`, everyone who sees fields): Shapefile, KML or GeoJSON of the fields ticked (all with an outline to start with), with the main crop of a chosen season; built in the browser by `exportShapes.ts` (Shapefile: polygons with outer rings clockwise, `.shp`, `.shx`, `.dbf` in UTF-8 with a `.cpg`, `.prj` WGS84, zipped by the records feature's `zip`). Attributes: name, type, area, treated area, season, crop, crop code, parcel identifiers; no prices. The files were opened with GDAL 3.12 and pyshp when this was built.
- **The treatment form** offers the treated area as the default for a spraying or a fertilizing on a field with excluded areas and no crop area of its own, with a hint naming both figures; other work defaults to the whole field (`resolveTargets` in `fieldwork`, see [crops-and-treatments.md](crops-and-treatments.md)).

## Tests

API: `apps/api/test/fields-drawing.test.ts` (drawn and edited outlines, their checks, reset, permissions, other farms, past seasons keeping their area in the report and the field card), `fields-split.test.ts` (split, merge, excluded areas), shapes from `fields-shapes.ts`. Shared: `packages/shared/test/fields-geometry.test.ts` (area, checks, cutting, joining, buffers, the treated area, the inputs). Web: `apps/web/test/fields-geometry.test.ts` (the shape editor and snapping, the three export formats read back by an independent reader, the season's area in the rotation and on the field card). Browser: `e2e/fields-geometry.spec.ts` (draw a field and drag a corner, adjust a parcel's outline and reset it, a strip and the treated area in the treatment form, split and merge, export in three formats), at phone and desktop size.

## Not built

An outline per season (decided against: one current outline, past seasons keep their area), importing shapes (Shapefile, KML; the ARiMR GML of eWniosekPlus is imported as the application's agricultural parcels, whose outline can become a new field's drawn boundary: [arimr-import.md](arimr-import.md)), cutting a hole or a part off with a drawn shape (draw the outline again, or mark an excluded area), simplifying an outline, snapping to KIEG parcel lines of parcels the farm has not added, moving the season's records into the new pieces of a split, restoring a deleted or merged field.
