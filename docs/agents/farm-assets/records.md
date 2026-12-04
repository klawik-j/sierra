# Records and printouts

Documents made from the fieldwork records: the plant protection record (ewidencja zabiegów środkami ochrony roślin) with its completeness check, a field's card (karta pola) per season, and the season's treatment list for a spreadsheet. Everything is built from what [crops-and-treatments.md](crops-and-treatments.md) stores; nothing is saved by this feature. Product decisions: §4.16 of [docs/REQUIREMENTS.md](../../REQUIREMENTS.md); the law and the format decision: section 13 of [docs/FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md).

## Code

| Where | Holds |
|---|---|
| `packages/shared/src/features/records/` | `enums.ts` (`recordGaps`, `recordGapSeverity`), `types.ts` (`ProtectionRowDto`, `ProtectionRecordDto`, `FieldCardDto`, `RecordParcelDto`), `rows.ts` (`protectionRows`, `rowGaps`, `rowComplete`, `recordSummary`, `parcelText`, `calendarYear`, `seasonWindow`), `contract.ts` |
| `apps/api/src/features/records/` | `routes.ts`: the two read endpoints. Uses `treatmentDtos`, `cropDtos`, `yieldDtos` (fieldwork), `recordFields` (fields), `listMembers` (team), `fileDto` (files) |
| `apps/web/src/features/records/` | `RecordsPage.tsx` (`/records`), `ProtectionRecordPage.tsx` (`/records/protection`), `FieldCardPage.tsx` (`/records/fields/:fieldId`), `TreatmentListPage.tsx` (`/records/treatments`), `RecordParts.tsx` (`BackLink`, `PeriodPicker`, `DownloadButtons`, `GapBadge`, `FixActions`), `period.ts` (presets and the URL), `protection.ts` (the record as a table, its info sheet and JSON), `treatmentList.ts` (filters and the list's table), `pdfModel.ts` (what each PDF shows, testable without a PDF library), `pdfDoc.ts` (draws a model with jsPDF; loaded lazily), `xlsx.ts` (a small XLSX writer: stored ZIP, inline strings), `files.ts` (`csv`, `saveFile`, `fileSlug`; these and `xlsx` are exported from the index for `rotation`'s export), `useRecordFiles.ts` (the downloads), `fonts/` (Figtree Regular and Bold, Latin with Polish letters, SIL OFL), `queries.ts`, `pl.ts`, `en.ts` |
| `apps/web/src/core/i18n/index.tsx` | `translator(locale)`: the texts of one language whatever the user's, for the record's files |

Links in: the sidebar and the phone's More screen ("Ewidencje"); `/crops` has "Karta pola" on each field's card and, on the treatment log, "Lista do arkusza" and "Ewidencja ŚOR" for the season; a field's page has "Karta pola" next to each season with records (`FieldSeasons`).

## Model

No tables. The record reads `treatments` (status `done` only), `treatment_products` with `products` (kind `plant_protection` only), `crops`, the field's `assets` row (deleted ones too), `field_parcels` and `parcels`, `register_products.registration_no` (when the farm's product has no number of its own), and `users` through `memberships` (people who left keep their name). The field card adds `yields` and the field's photos (`files`).

## Behaviour

- **A line of the record** is one plant protection product of one done treatment of one field (`protectionRows`, shared, unit-tested). A done spraying without any plant protection product is a line too, with no product and the gap `product`, so a forgotten product is seen. Other work (sowing, other) appears only with a plant protection product (treated seed). Fertilizers and other products of a tank mix are left out. Lines run oldest first: day, start time, field.
- **Items of a line**: day, start time, field and its cadastral parcels (TERYT identifiers; the LPIS "działka rolna" is not available), crop with its EPPO code, BBCH, product with its authorisation number (the farm's, else its register entry's), dose per hectare and unit, treated area, total quantity, spray liquid, reason, who did it.
- **Completeness** (`rowGaps`): `product`, `registrationNo`, `startTime`, `crop`, `eppo`, `bbch`, `reason`, `location` (the field has no parcels). All are `missing` except `eppo`, a `note`: a catch crop or the farm's own crop has no EPPO code and nothing can fix it. A line is complete with notes only (`rowComplete`). BBCH 0 is a stage.
- **Fixing**: "Uzupełnij zabieg" opens the treatment form on that record (for whoever may edit it, `canEditFieldRecord`) for the start time, crop, BBCH, reason or product; "Uzupełnij nr zezwolenia" opens the product's page; "Dodaj działki" the field's page (not for a deleted field). After a save every query of the farm is refreshed, so the record updates.
- **Period**: a calendar year (default: this one, the unit the law counts in), a season (harvest year: `treatments.season`), or days from–to. The screen also narrows to chosen fields (chips; deleted fields with lines are offered, marked). The URL keeps it all: `?year=2026`, `?season=2027` or `?from=&to=`, `&fields=a,b`, `&missing=1`.
- **Files of the record are always in Polish** (a document for the Polish inspection), whatever the user's language; the screen follows the user's. PDF: A4 landscape, farm name and address, period, number of lines, when generated, a table with a column per item (missing items tinted), the legal basis, a signature line, "Strona X z Y" and the farm and period on every page. XLSX: sheet "Ewidencja" (a column per item plus "Braki w ewidencji"; days ISO, numbers as numbers, bold frozen header with filters) and sheet "Gospodarstwo" (farm, address, period, lines, generated, legal basis). CSV: the same columns, UTF-8 with BOM, `;` and decimal commas, text that a spreadsheet would run as a formula gets an apostrophe. JSON: `format: "sierra.plant-protection-record/1"`, English keys, crop by EPPO code, location by parcel identifiers, `missing` per line.
- **The field card** (per field and season; a deleted field's too, with the area it had and the parcels it lay on): area to calculate with in the season (for a past season, the one it kept when the field's land changed later, marked so; `cardAreaBasis`) and its basis, land use, parcels' area and soil classes, the parcels (identifier, precinct, commune, area, classes), the season's crops, every done treatment oldest first with products, doses and totals, BBCH, reason, spray liquid and who, the yields with yield per hectare and moisture, and photos of the field uploaded in the season's window (1 August before to 31 October, newest 12; none for a deleted field). On screen as it prints; PDF A4 portrait in the user's language, photos optional (thumbnails).
- **The treatment list**: the season's records (planned ones too) filtered by field, crop (or none), kind, product, who, status and days; one spreadsheet row per product line (a record without products is one row; with a product filter only that product's lines), oldest first; XLSX and CSV in the user's language (Polish: `;` and decimal commas).
- **No prices anywhere**: the records are for every member. Prices stay in `economics`.
- **Built in the browser**: the server only answers JSON. XLSX and CSV are written by `xlsx.ts` and `files.ts` (no library); the PDF by jsPDF with jspdf-autotable, in the chunk `pdfDoc` (about 140 kB gzipped) that the records screens start loading when they open and nothing else loads. The fonts are fetched once per page load and only the glyphs used are embedded (a record PDF is about 20 kB).

## API

All under `/api/o/:orgId`, for every member (no capability: the records carry no prices).

| Method and path | Notes |
|---|---|
| `GET /records/protection?from=&to=` or `?season=` | `ProtectionRecordDto`: `from`, `to` (or `season`) and `rows`. Without a period, this calendar year (server time). A day that does not exist, `from` after `to` or a season outside 1990–2100 is 400 `validation`. Done treatments only; deleted fields included, with their parcels |
| `GET /records/fields/:id?season=` | `FieldCardDto`. `season` is required (400 `validation`). A deleted field of the farm answers; a machine, another farm's field or an unknown id is 404 |

## Web

- **`/records`** ("Ewidencje i raporty"): three cards. The plant protection record with a period picker and its completeness ("1 wpis do uzupełnienia" or "Ewidencja kompletna"), "Sprawdź i pobierz"; the field card with a field and a season, "Otwórz kartę pola"; the treatment list with a season and the number of treatments, "Otwórz listę". A note on the law below.
- **`/records/protection`**: period picker, field chips, the completeness card (lines, treatments, fields; each missing item with its count; "Tylko do uzupełnienia"), the download card (PDF, XLSX, CSV, JSON), then the lines: a table like the PDF on a desktop, a card per line on a phone, missing items tinted, gaps as badges and the fix actions.
- **`/records/fields/:fieldId?season=&photos=0`**: field and season pickers, "Zdjęcia w PDF (n)", PDF, and the card as it prints.
- **`/records/treatments?season=&fieldId=&crop=&kind=&productId=&performedBy=&status=&from=&to=`**: the filters, the count and area, XLSX and CSV, the list.

Polish words: ewidencja zabiegów środkami ochrony roślin (ŚOR), karta pola, numer zezwolenia, przyczyna zabiegu, faza BBCH, działka ewidencyjna, braki, uzupełnij.

## Tests

API: `apps/api/test/records.test.ts` (the lines and every item, plans left out, fertilizers left out, periods and their validation, employees read it, a spraying without a product, the register's number, a deleted field's lines with its parcels, a person who left, another farm; the field card's content, no money, another season, a deleted field's card, 404 for a machine, another farm and unknown ids, 400 without a season). Shared: `packages/shared/test/records.test.ts` (lines, plans, kinds, order, gaps and notes, summary, `parcelText`, periods). Web logic: `apps/web/test/records.test.ts` (ZIP and XLSX read back with CRCs checked, CSV in both languages, the record's table, info sheet and JSON, the PDF models, the treatment list's filters and table, periods in the URL). Browser: `e2e/records.spec.ts` (the record from the navigation: plans left out, missing items, the treatment form fixing two of them, then CSV, XLSX, JSON and PDF checked; an employee and an empty season; a field card from the field's page with its PDF; the treatment list filtered and exported). Labels of every gap in `dictionaries.test.ts`.

## Not built

The farm's producer number (numer identyfikacyjny ARiMR) and NIP on the record (not stored); the LPIS agricultural parcel as the location (needs the ARiMR GML import, Phase B); nitrogen fertilizing records (Phase C); an export to the government's record tool (none exists yet); seed treatment and closed-space items of the Annex; signing the PDF electronically; sending a document by e-mail.
