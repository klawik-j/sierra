# ARiMR application import: agricultural parcels (działki rolne)

Phase B feature 3. A farm's yearly area-aid application (wniosek o płatności obszarowe) declares its agricultural parcels (działki rolne, the LPIS/GSA parcels) with their crops; eWniosekPlus exports them as GML ("Powierzchnie deklarowane (Działki rolne)" → "Eksportuj do GML"). Sierra reads that file, matches each parcel to a field by overlap, links it, makes a new field of it or leaves it out, sets the season's crops, and uses the parcels as the location in the plant protection record. Product rules: FR-A1 to FR-A9 in [docs/REQUIREMENTS.md](../../REQUIREMENTS.md) §4.19; the file format, what was verified and what inferred, and the sources: [docs/FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md) §17.

## Code

Feature folder: `lpis`.

| Where | Holds |
|---|---|
| `packages/shared/src/features/lpis/` | `xml.ts` (`parseXml`, `descendants`, `XmlError`: a small XML reader that refuses any document type), `projection.ts` (`toPuwg1992`, `fromPuwg1992`: EPSG:2180 by Krüger's series), `gml.ts` (`parseAidGml`, `decodeGml`, `yearFromFileName`, `GmlError`, `gmlErrors`, `gmlWarnings`, `GML_LIMITS`, `DeclaredParcel`), `crops.ts` (`cropFromArimr`, `lpisFieldName`), `matching.ts` (`lpisOverlaps`, `suggestedField`, `isLpisMatch`, `LPIS_MATCH_SHARE`, `lpisChanges`; uses polyclip, so only the API imports it), `enums.ts` (`lpisActions`, `lpisStatuses`, `lpisChangeKinds`, `LPIS_FILE_EXTENSIONS`, `LPIS_MAX_FILE_BYTES`), `schemas.ts` (`lpisDecisionInput`, `lpisImportInput`, `lpisParcelInput`), `types.ts` (`LpisParcelDto`, `LpisImportDto`, `LpisPreviewDto`, `LpisPreviewParcelDto`, `LpisImportResultDto`), `contract.ts` |
| `packages/shared/test/lpis-fixtures/` | Synthetic files: `ewniosekplus-uprawy.gml` (what OpenLayers' GML 3.2 writer makes of three parcels near Gniezno: a hole, a MultiSurface, unrounded easting-first EPSG:2180), `ewniosekplus-uprawy-korekta.gml` (the corrected application: A smaller, B gone, C's crop changed, D new), `inny-program-urn.gml` (prefixes, windows-1250, northing first under a URN, other attribute names and order, a code, m²), `gsa-wfs-4326.gml` (the public GSA layer's shape: GML 2 coordinates, latitude first, "1.5 ha", no designation). Written from WGS84 rectangles with `toPuwg1992`; the API and browser tests use them too |
| `apps/api/src/features/lpis/` | `routes.ts` (the endpoints), `upload.ts` (`readLpisUpload`: the multipart file, type and size checks, ZIP, decoding, parsing errors as 400), `zip.ts` (reads one entry of a ZIP in memory with size limits), `records.ts` (`lpisByField`, for the records feature), `index.ts` |
| `apps/web/src/features/lpis/` | `LpisPage.tsx` (`/fields/arimr?season=`: the year, the imported application by field with the map, the upload), `ImportPreview.tsx` (loaded on demand: the preview and the choices), `FieldLpis.tsx` (the card on a field's page), `parts.tsx` (`LpisLetter`, `AreaFigures`, `signedHa`, `pctText`), `plan.ts` (the screen's logic without React: initial choices, `changeChoice`, `choiceProblem`, `importInput`, `importSummary`, `fieldOptions`, `areaDifference`, `cropMismatch`, `declaredOn`), `queries.ts` (`useLpisImports`, `useLpisParcels`), `pl.ts`, `en.ts` |

Links in: "Wniosek ARiMR" on `/fields` (a button with an icon only on a phone), "Cały wniosek" on the field's card. `FieldLand` (fields) shows `FieldLpis` under the area and draws the latest season's parcels on the field's map (`LandMap` tone `lpis`, dashed, clickable like a field). `useOrgApi().postForm(path, form)` in `core/queries.ts` sends a `multipart/form-data` endpoint of the contract.

## Data

Migration `0013_lpis_parcels.sql`.

| Table | Notes |
|---|---|
| `lpis_imports` | One per farm and season (unique): `source` (`ewniosekplus-gml`), `fileName`, `farmNumber` (the file's `gospodarstwo`), `parcelCount`, `skipped` (designations left out), `importedBy`, `importedAt`. The file itself is never stored |
| `lpis_parcels` | One per farm, season and `designation` (unique): `fieldId` (required; a field may hold several, a parcel one field), `cropName` and `cropCode` (as declared; eWniosekPlus gives a name only), `crop` (Sierra's crop as confirmed on import), `declaredAreaHa`, `geometry` (GeoJSON WGS84 from the file) and `areaHa` (measured from it), `payments`, `ecoSchemes`, `importedAt` |

- **The season** is the application year, which is the harvest year (the 2027 application declares winter wheat sown in autumn 2026).
- **A deleted field** keeps its parcels (the records of its season keep their location); `GET /lpis/parcels` lists live fields' only. Deleting the field asset for good cascades.
- **Matching** (`lpisOverlaps`): the parcel's outline intersected with every live field's outline whose box it meets; a field sharing at least 80% of the parcel's area or of its own is the same land (`suggestedField` takes the one sharing most). The preview lists up to five fields per parcel.
- **What changed** (`lpisChanges`): the crop (name or code, ignoring case and spaces), the declared area (more than 0.00005 ha), the outline (what the two do not share is half a percent or more of both together).

## API

All under `/api/o/:orgId`. Reading is for every member; everything else needs `assets.manage` (owner, admin).

| Method and path | Notes |
|---|---|
| `GET /lpis/imports` | `LpisImportDto[]`, newest season first, with the importer's name |
| `GET /lpis/parcels?season=&fieldId=` | `LpisParcelDto[]` of live fields, newest season first, designations in order |
| `POST /lpis/preview` | `multipart/form-data`: `season`, then `file`. Reads the file against the farm's live fields and the season's stored parcels; saves nothing. Answers `LpisPreviewDto`: per parcel the overlaps, `suggested` (`field` with the id: the field it was linked to before if still live, else the match; `skip` when left out before; `create` when it has a valid outline; else `skip`), `status` (`new`, `changed`, `unchanged`, `skipped`), `changes`, `before`, `problem` (why the outline cannot be a field), the crop (the one confirmed before while the declared crop is the same, else `cropFromArimr`); `removed` (stored parcels the file lacks), `previous`, `warnings`, `yearHint` |
| `POST /lpis/import` | `multipart/form-data`: `data` (JSON `LpisImportInput`: `season`, a decision per designation), then the same `file`. In one transaction: stored parcels of the season not kept are deleted; a `create` makes an arable field (meadow for grass) named as given (default "A – crop") with the outline as its `manual` boundary (logs `created`); kept parcels are inserted or updated; `setCrop` adds the main crop where the field has none in the season (`other` with the declared name when no crop is picked); `lpis_imports` is replaced; each field touched logs `lpisImported` with the season and designations. Answers `LpisImportResultDto` |
| `PATCH /lpis/parcels/:id` | `{ fieldId }`: moves it to another live field (logs `lpisImported` there) |
| `DELETE /lpis/parcels/:id` | Removes it; the season's `parcelCount` follows |
| `DELETE /lpis/imports/:season` | Removes the season's parcels and import; fields and crops stay |

- **Upload checks** (`readLpisUpload`): the name must end in `.gml`, `.xml` or `.zip` (else 415 `lpis_file_type`); at most 25 MB (413 `too_large`); a ZIP (by its signature) is opened on the server: the `.gml`/`.xml` named like the export (`uprawy`, `dzialk`, `rolne`) or the largest, unpacked to at most 60 MB, checked before and while inflating (413 `too_large`, 400 `lpis_bad_zip`, `lpis_zip_no_gml`). The text is decoded in the declared encoding.
- **Parse errors** (400, from `GmlError`): `gml_not_xml`, `gml_doctype` (any `<!DOCTYPE`: no entity is ever read), `gml_too_complex`, `gml_no_parcels`, `gml_reference_parcels` (the reference parcels' export), `gml_unsupported_crs`, `gml_outside_poland`, `gml_too_many_parcels` (1000).
- **Import errors**: `validation` (no season, bad JSON, a designation decided twice, `field` without `fieldId`), 404 for a field not live in the farm, 409 `lpis_file_changed` (a decision for a parcel the file lacks), 400 `lpis_no_outline` or the geometry problem (`boundary_*`) for a `create` whose outline cannot be a field.
- **Axis order**: `readAgainst()` reads the file as declared; when it is EPSG:2180, the farm has field outlines, and no parcel touches any field, it reads it the other way round too and keeps that when it does (warning `axes_swapped`). The import repeats the same reading, so preview and import agree.

## Records

`lpisByField(orgId, fieldIds, season?)` gives the records feature the parcels of fields, deleted ones included. The plant protection record's line has `lpis` (designations of the field in the treatment's season); the location gap needs neither them nor cadastral parcels; `locationText(row, label)` (shared) prints "działki rolne A, B (wniosek ARiMR 2027)" or falls back to `parcelText`. The files add the column "Działki rolne (wniosek ARiMR)" before the cadastral one; the JSON adds `field.agriculturalParcels` and `field.applicationYear` and its `location` follows `locationText`. The field card (`FieldCardDto.lpis`) lists the season's parcels first, on screen and in its PDF. See [records.md](records.md).

## Web

- **`/fields/arimr`** ("Wniosek ARiMR"): the year (`?season=`, by default the newest imported one, else this calendar year) with the hint that it is the harvest season. Without an import: for managers one drop area (choose a file, or drop it on a desktop) and how to export the file from eWniosekPlus; for others a note. With one: the file, who and when, the count, the producer number, what was left out, "Wczytaj poprawiony wniosek" and "Usuń wniosek z Sierry" (managers); the declared, Sierra's and the difference in total (a row each on a phone, three columns from `sm` up); a card per field with its parcels (letter, crop, declared area, payments; managers move a parcel with a select or remove it), the declared against Sierra's area for the season (`fieldAreaIn`) with the difference and the crop hint; the map with the fields and the parcels.
- **The preview** (`ImportPreview`, lazily loaded): notices (a year in the file name other than the one picked, a season already imported, the file's warnings), then a card per parcel: letter, declared crop and code, declared and measured area, payments and eco-schemes, status badge, what changed and what it was, where it lies ("100% działki leży na polu „Przy drodze” (91% pola)"); the choice as three segments (link, new field, leave out), the field (those it lies on first, with the share) or the new name, Sierra's crop, the switch to set it as the season's main crop (or why not: the field has a crop; the hint when it differs); parcels that will be removed; the summary and "Importuj". The map colours parcels by choice (green link, blue new, grey left out), a tap on one brings its card into view. Phone: the map above the cards; desktop: the cards beside a sticky map.
- **The field's page**: `FieldLpis` ("Wniosek ARiMR 2027"; season chips when there are several, "Cały wniosek"): the parcels, declared / Sierra's / difference (warning colour from 2%), the crop hint; the parcels dashed on the field's map.

## Tests

API: `apps/api/test/lpis.test.ts` (preview matching and suggestions, nothing saved; owner and admin only, employees read; import linking, creating, leaving out and setting crops; the record's and field card's location; re-import statuses, changes, removals and the same file again; move, remove, delete a season; another farm's ids 404 and their own matching; decisions that do not fit the file), `lpis-upload.test.ts` (type and size limits, a missing file, the season, malformed XML and wrong files, DOCTYPE/XXE/entity expansion refused, ZIPs including a bomb and one that lies about its size, other writers' files, the swapped-axes file read by the fields, the projection against proj4). Shared: `packages/shared/test/lpis.test.ts` (projection against the meridian arc, points, ARiMR's own service and round trips; the XML reader; the parser on every fixture and on variants: missing and repeated designations, m², `pos`, `coordinates`, axis order, wrong files, encodings, the year in the file name; crops in words; matching and changes; decisions) and `records.test.ts` (the location). Web: `apps/web/test/lpis.test.ts` (`plan.ts`), `records.test.ts` (the column, JSON, PDF location and the field card's table), `dictionaries.test.ts` (texts for every error, warning, action, status and change). Browser: `e2e/lpis.spec.ts` (two fields, the fixture imported: one matched, one created, one left out; crops set; the record's location; the field's card; a corrected file with what changed; an employee only reads), at phone and desktop size.

## Not built

The reference (cadastral) parcels of each agricultural parcel (eWniosekPlus has them only in its CSV export), GAEC 7 and eco-schemes checked on the declared parcels, a parcel split between two fields, the LPIS designation in the field shape export, comparing outlines season by season, importing other shape files (Shapefile, KML).
