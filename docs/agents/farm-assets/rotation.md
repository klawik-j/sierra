# Crop rotation and planned yields

What each field grew and will grow, season after season (płodozmian), with the yield planned for each crop and what was harvested against it, rotation hints (agronomic breaks, GAEC 7, the eco-scheme's crop structure), the map coloured by a season, and the grid as XLSX or CSV. Phase B feature 1 of the roadmap; REQUIREMENTS §4.18; sources and how the rules are read: [FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md) §15. The crops themselves (one per field and season, the crop form) belong to `fieldwork`: [crops-and-treatments.md](crops-and-treatments.md).

## Code

Feature folder `rotation` in all three workspaces.

| Where | Holds |
|---|---|
| `packages/shared/src/features/rotation/` | `schemas.ts` (`rotationFillInput`, `rotationCopyInput`, `plannedYieldInput`), `types.ts` (`RotationFillDto`, `RotationCopyDto`, `PlannedYieldDto`), `plans.ts` (`yieldUnitKg`, `convertYield`, `cropAreaHa`, `cropPlans`, `summarizePlans`; types `AreaCrop`, `PlanCrop`, `PlanYield`, `CropPlan`, `CropPlanSummary`), `rules.ts` (`gaecCrops`, `gaecCrop`, `gaecExcluded`, `breakRules`, `GAEC_FROM`, `GAEC_MAX_RUN`, `fieldHints`, `rotationHints`, `hintLevel`, `gaec7`, `ecoDiversity`, the Annex 5 lists `soilImproving`, `cerealCrops`, `soilDepleting`, `ecoChecks`), `contract.ts` |
| `apps/api/src/features/rotation/` | `routes.ts`: the three bulk changes; uses `insertCrop` of `fieldwork` |
| `apps/web/src/features/rotation/` | `RotationPage.tsx` (`/rotation`), `RotationTable.tsx` (desktop grid; `GridActions`, `HintMark`), `RotationList.tsx` (phone: a card per field, seasons as a strip), `CellSheet.tsx` (one field and season: crops, add, hints explained; `HintItem`, `HintDisclaimer`), `FillDialog.tsx`, `CopyDialog.tsx`, `FieldChecklist.tsx` (fields to tick with two seasons' crops, `PickChip`, `CropsLine`), `SeasonCard.tsx` (hectares per crop, GAEC 7, the eco-scheme, the season's hints), `SeasonParts.tsx` (`SeasonSwitcher`, `AreaBar`, `AreaLegend`), `PlanView.tsx` (plan against harvest, one plan for a crop), `RotationMap.tsx` (the map view; `useCropColoring` for the fields map), `CropChip.tsx` (`CropChip`, `CropDot`, `cropTint`), `grid.ts` (`seasonWindow`, `buildRows`, `leadCrop`, `filterRows`, `seasonAreas`, `groupRows`), `hints.ts` (texts of a hint, by cell), `exportRotation.ts` (`cellText`, `rotationTable`, `cropsTable`), `season.ts` (`useRotationSeason`, `useColorMap`) |

The web feature uses `fieldwork` (crops, yields, `cropName`, `cropColor`, the crop form through `useForms`), `fields` (`useFields`, `LandMap`), `assets` and `records` (its XLSX writer and `csv`, `saveFile`, `fileSlug`, `mime`, exported from its index). `fields` uses `rotation` back (`useCropColoring` on `/fields`): a two-way dependency, nothing runs at module load. The shared `plans.ts` uses `cropKey` of `economics`.

## Data

No table of its own. `crops` has `plannedYield` (per hectare, nullable) and `plannedUnit` (`t`, `dt`, `kg`, `pcs`; default `t`), migration `apps/api/drizzle/0011_planned_yields.sql`; they are part of `cropInput`, `cropUpdate` and `CropDto`. Everything else (grid, hectares, plans, hints) is worked out in the browser from `GET /assets`, `GET /fields`, `GET /crops` (every season) and `GET /yields`.

- **Areas.** A crop's hectares are its own `areaHa`, else what the field's other crops of the same role in the season leave, shared equally (`cropAreaHa`). Field areas are the season's: today's (`FieldDto.areaHa`), or for a past season the area it kept when the field's land changed later (`rowArea`, `fieldAreaIn` with `FieldDto.pastAreas`; see [field-geometry.md](field-geometry.md)). The GAEC 7 and eco-scheme checks of the chosen season use the same.
- **Planned against harvested** (`cropPlans`): planned total = per hectare × the crop's area; harvested = the main output of the yields of the crop (a yield without a crop counts for the field's only main crop of the season), converted to the plan's unit (t, dt, kg convert; pieces do not and are counted apart), per hectare over the harvested area; ratio = harvested per hectare ÷ planned per hectare. `summarizePlans` adds them up per crop (`cropKey`) in the first plan's unit.

## Rotation hints (`rules.ts`)

Only main crops are compared; catch crops count only as the GAEC 7 exception. Every rule here is a hint, and the web says so wherever one is shown (`rotation.disclaimer`).

- **`break`**: a crop of `breakRules` back on the field before its break (whole seasons without it): rapeseed (winter and spring together), sugar beet, potatoes, peas, faba bean, soybean, sunflower, clover, lucerne, oats 3; lupin 4. A perennial stand (grass, clover, lucerne) is one stand over its seasons, judged when it starts. **`beet_after_rapeseed`**: sugar beet straight after rapeseed.
- **`repeat`** (info): the same plant (winter and spring forms together, grain and silage maize together) in consecutive seasons, from the second; not for crops with a break rule, perennials, fallow or catch crops.
- **`gaec_repeat`**: on an arable field, the same GAEC 7 crop for more than 3 seasons counted from 2023, unless the crop is one GAEC 7 leaves out or the field has a catch crop in that season or the one before; replaces `repeat`.
- **`gaec7(fields, crops, season)`**: arable land = fields of type `arable` with an area; exemptions (`small` up to 10 ha, `grass_legumes_fallow`, `grassland`); the rotation test (40% changed, of the hectares that can be compared, `gaecExcluded` crops left out; no field over 3 seasons) and the diversification fallback (2 crops and 75% up to 30 ha; 3 crops, 75% and 95% over). A GAEC 7 crop is a genus with winter and spring apart (`gaecCrops`). Hectares without a main crop are left out and reported (`unknownHa`).
- **`ecoDiversity`**: the eco-scheme practice "Zróżnicowana struktura upraw", each condition with its value (`ecoChecks`).
- The web checks GAEC 7 from season 2025 and the eco-scheme from 2023; seasons after 2026 say they are checked by the 2026 rules (`RULES_YEAR` in `SeasonCard.tsx`). Update `rules.ts`, the texts and FEATURE-RESEARCH §15 when the 2027 regulation is published.

## API

All under `/api/o/:orgId`, all `fieldwork.manage` (owner, admin); an employee gets 403. Ids of fields must be the farm's live fields (another farm's, a deleted field or a machine: 404, nothing saved).

| Method and path | Notes |
|---|---|
| `POST /rotation/fill` | `{ season, fieldIds, crop, name, variety, role, plannedYield, plannedUnit }`: on each field the first crop of that role in the season is changed (crop, name, variety; its records, area and notes stay), or a crop is added through `insertCrop` (records waiting for a crop join it, as `POST /crops`). The plan is set as given; an empty plan keeps the field's own when its crop stays the same. Answers `{ created, updated }` |
| `POST /rotation/copy` | `{ from, to, fieldIds? }`: every crop of `from` (crop, name, variety, role, area, plan; not notes) of the listed fields, or of every live field with crops in `from`, to `to`; fields with any crop in `to` are skipped. Answers `{ created, fields, skipped }` |
| `PUT /rotation/planned-yield` | `{ season, crop, name, plannedYield, plannedUnit }`: every crop of the farm with that code in the season (for `other`, with that name, any case); null clears. Answers `{ updated }` |

## Web

- **`/rotation`** ("Płodozmian"; sidebar after Uprawy, on a phone under Więcej; a link to `/crops` of the season at the bottom). URL: `?view=grid|map|plan&type=&crop=&group=1`. The season switcher (a strip of six seasons, arrows move it a season) picks the chosen season, shared in memory with the fields map (`useRotationSeason`). The season card shows the hectares per crop and, folded, "Zasady i wskazówki": GAEC 7, the eco-scheme and the season's hints, with the disclaimer; its summary shows badges (GAEC 7 ✓ / sprawdź / nie dotyczy, Ekoschemat ✓, n wskazówek).
  - **Tabela**: desktop table (sticky field column and header, chosen season tinted, an area bar and "Wypełnij" per season, chips that open the crop form, "+" or "Ustal uprawę" to add, a hint mark that opens the cell); phone cards with a strip of seasons (tap an empty season to set its crop, any other to open the cell sheet). Filters: type of field, crop in the chosen season (or none), group by crop.
  - **Mapa**: fields in their crop's colour for the chosen season (main crop, else catch crop, grey without), legend with hectares, a tapped field's crops over the shown seasons.
  - **Plony**: per crop (plan per hectare and in total, harvested, %, "Plan dla wszystkich" for managers) and per field (a table on a desktop, a list on a phone; a tap edits the crop).
  - Header: "Wypełnij" and "Kopiuj sezon" (managers), "XLSX" (sheets "Płodozmian" and "Uprawy i plony") and "CSV" (the grid), of the fields shown, in the user's language.
- **The crop form** (`fieldwork`) has "Planowany plon" per hectare with its unit and the total for the crop's area, and a switch "Ten sam plon dla wszystkich pól z uprawą … w sezonie …" that calls `PUT /rotation/planned-yield` after saving.
- **`/fields`**: a select "Koloruj pola wg upraw" (off, or a season; remembered on the device in `sierra.rotation`) colours the map, with a legend and a link to the grid below it.
- Colours: `cropColor` of `fieldwork` (the farm's own crops get one of six colours by their name); chips are a tint of the colour mixed with the surface, so text stays the theme's in light and dark mode.

Polish words: płodozmian, zmianowanie, dywersyfikacja upraw, przedplon, plon główny, międzyplon, wsiewka, planowany plon, przerwa w uprawie, grunty orne, ekoschemat, norma GAEC 7.

## Tests

API: `apps/api/test/rotation.test.ts` (planned yield on a crop; one plan for a crop and season, own crops by name, other farms untouched; fill creating and changing crops, records joining, plans kept or dropped; managers only and live fields of the farm; copy skipping fields with crops, all fields or chosen ones, deleted fields and other farms left out). Seed: `cli.test.ts` (crops from three seasons back to the next one, planned yields). Shared: `packages/shared/test/rotation.test.ts` (inputs, unit conversion, crop areas, plans and their sums, every hint kind, GAEC 7 tests, thresholds and exemptions, the eco-scheme), `fieldwork-schemas.test.ts` (planned yield in the crop input). Web logic: `apps/web/test/rotation.test.ts` (rows, filters, hectares and groups, export tables and CSV, hint texts). Browser: `e2e/rotation.spec.ts` (fill a season from last season's crop, a short-break hint and its sheet, a plan for all fields, plan against harvest, the map coloured, copy to next season, XLSX and CSV, the fields map coloured; an employee sees but cannot change), on phone and desktop.

## Not built

Planned revenue (planned yield × price) in the economics report; budgets; the farm's own break rules or crop families; hints from catch crop species; checking GAEC 7 on ARiMR's LPIS parcels (needs the GML import); multi-year rotation templates.
