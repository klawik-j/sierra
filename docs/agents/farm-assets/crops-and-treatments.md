# Crops, treatments, yields and the product list

What each field grows in each season, what was done on it (tillage, sowing, fertilizing, spraying, harvest) with which products and doses, and what it yielded. The farm's own product list (fertilizers, plant protection products, seed) feeds the treatment form. This is step 2 of the plan in [docs/FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md); step 3 (economics, [economics.md](economics.md)) puts prices on these records.

## Code

Two feature folders: `fieldwork` (seasons, crops, treatments, yields) and `products` (the product list). `fieldwork` uses `products`; purchases from KSeF (step 4) are meant to point at `products` too.

| Where | Holds |
|---|---|
| `packages/shared/src/features/fieldwork/` | `enums.ts` (`cropCodes`, `winterCrops`, `cropRoles`, `treatmentKinds`, `yieldUnits`, `yieldOutputs`), `schemas.ts` (`season`, `cropInput`, `cropUpdate`, `treatmentInput`, `treatmentLineInput`, `yieldInput`), `types.ts` (`CropDto`, `TreatmentDto`, `TreatmentLineDto`, `YieldDto`), `rules.ts` (`canEditFieldRecord`, `workSeason`, `suggestCrop`, `lineAmounts`), `contract.ts` |
| `packages/shared/src/features/products/` | `enums.ts` (`productKinds`, `productUnits`), `schemas.ts` (`productInput`), `types.ts` (`ProductDto`), `contract.ts` |
| `apps/api/src/features/fieldwork/` | `routes.ts` (the plugin), `crops.ts`, `treatments.ts`, `yields.ts`, `access.ts` (field, crop, machine and member checks, `seasonQuery`) |
| `apps/api/src/features/products/` | `routes.ts`; `assertProductIds()` for the treatment routes |
| `apps/web/src/features/fieldwork/` | `CropsPage.tsx` (`/crops`), `FieldSeasons.tsx` (the section on a field's page), `TicketTreatments.tsx` (the block in the ticket drawer), `TreatmentForm.tsx` with `TreatmentProducts.tsx` (product lines; `productChoices()` is what the product picker offers) and `CropPick.tsx` (which crop a record belongs to), `CropForm.tsx`, `YieldForm.tsx`, `Records.tsx` (`TreatmentList`, `YieldList`), `labels.tsx` (icons, crop names, number parsing, season choices), `queries.ts` |
| `apps/web/src/features/products/` | `ProductsPage.tsx` (`/products`), `ProductForm.tsx` (also opened on top of the treatment form), `queries.ts` |

The dialogs are opened through `useForms()`: kinds `crop`, `treatment`, `yield`, `product` in `core/forms.ts`. A treatment is in the quick-add menu. `AssetPage` shows `FieldSeasons` for fields; `TicketDrawer` shows `TicketTreatments`. Both are two-way feature dependencies (`fieldwork` uses `assets` and `tickets` too); nothing runs at module load.

## Model

| Table | Notes |
|---|---|
| `crops` | What a field (`fieldId` → `assets`) grows in a `season`: `crop` (code from `cropCodes`), `name` (the farm's own name; required for `other`), `variety`, `role` (`main` or `catch`), `areaHa` (null: the whole field), `notes` |
| `products` | `name`, `kind`, `unit`, `registrationNo` (plant protection: numer zezwolenia), `activeSubstance`, `notes`, `deletedAt` (archived) |
| `treatments` | `fieldId`, `cropId` (nullable), `season`, `kind`, `date`, `startTime`, `areaHa` (treated area, required), `ticketId`, `performedBy`, `reason`, `bbch`, `waterLPerHa`, `notes`, `createdBy` |
| `treatment_products` | One line per product: `productId`, `dose` (per hectare), `quantity` (total), `position`. Both in the product's unit |
| `treatment_machines` | Machines (assets of kind `machine`) used |
| `yields` | `fieldId`, `cropId` (nullable), `season`, `date`, `areaHa` (harvested), `quantity` (total) in `unit` (`t`, `dt`, `kg`, `pcs`), `output` (`main`, `straw`, `other`), `moisturePct`, `ticketId`, `notes`, `createdBy` |

Migration: `apps/api/drizzle/0004_fieldwork.sql`, new tables only.

- **A season is a harvest year** (an integer, no table). Winter wheat sown in September 2026 is season 2027. A record's `season` is its crop's season when it has a crop (the server enforces it, and a crop moved to another season takes its records along); without a crop it is what the client sent.
- **Which crop a record belongs to.** The form suggests one with `suggestCrop()` (shared, unit-tested) and shows it, with its season, in a picker the user can change: until July this year's crop; from August a harvest is this year's, tillage and sowing are for next year's crop, and other work goes to a late crop still standing (maize, beet, potatoes, sunflower, soybean) before next year's. "No crop" is offered for this year's and next year's season. Records saved without a crop join the crop set later for that field and season, when it is the season's only crop.
- **More than one crop per field and season** is allowed: a catch crop (`role: catch`) after the main one, or a split field (`areaHa` on each).
- **Crops are a fixed list** of codes translated in the web app, plus `other` with a name. Winter and spring forms are separate codes. The codes are stable keys; EPPO codes can be mapped onto them later.
- **Quantities.** Each product line stores the dose per hectare and the total, in the product's unit. The client sends either (or both, for a measured total); `lineAmounts()` works out the other from the treatment's area. Editing a treatment sends both recorded amounts back unchanged unless the user changes one of them or the area (then the totals follow the doses), so an unrelated edit never re-rounds a typed total. A product's unit cannot change once a treatment uses it, nor to another kind of unit (kg to l) once it has purchases (409 `product_unit_locked`), so recorded quantities keep their meaning.
- **History survives.** Fields are soft-deleted, and their crops, treatments and yields stay; DTOs carry `fieldName`, read without the `deletedAt` filter. A used product is archived (`deletedAt`), not deleted; it is not offered for new treatments but old lines still name it. A crop with records cannot be deleted (409 `crop_in_use`), only corrected. Deleting a ticket leaves `ticketId` (soft delete); a hard delete would set it to null. Treatments and yields themselves are deleted for real, with an entry in the field's history.
- **Money is not in these tables.** The `economics` feature prices `treatment_products.quantity` from purchases of the product, values `yields` through sales per crop and season, and keeps costs and revenues of its own; see [economics.md](economics.md). Nothing here exposes money to employees. Labour (time logged on `treatments.ticketId`) and machine time (`treatment_machines`) are not priced yet. Correcting a crop's season also moves its costs and revenues; creating a field's only crop of a season also attaches its costs and revenues without a crop; a crop's costs and revenues do not stop it being deleted (they fall back to the field).

## API

All under `/api/o/:orgId`. Everyone in the farm can read. Lists take `season=2027` and `fieldId`; treatments also `ticketId`.

| Method and path | Who | Notes |
|---|---|---|
| `GET /crops` | all | `CropDto[]` with `fieldName` and `recordCount` |
| `POST /crops`, `PUT /crops/:id`, `DELETE /crops/:id` | `fieldwork.manage` | A crop stays on its field (`cropUpdate` has no `fieldId`). Delete refuses with records: 409 `crop_in_use` |
| `GET /treatments` | all | `TreatmentDto[]`, newest first, with product lines (name, kind, unit) and machine ids |
| `POST /treatments` | `fieldwork.record` | Checks the field (live, kind `field`), crop (same field), ticket (the caller can see it), machines (kind `machine`), `performedBy` (active member, default the caller), products (not archived). Logs `treatmentAdded` on the field and on the ticket |
| `PUT /treatments/:id`, `DELETE /treatments/:id` | creator, or `fieldwork.manage` | PUT replaces everything, product lines and machines included. DELETE logs `treatmentRemoved` on the field |
| `GET /yields`, `POST /yields` | all / `fieldwork.record` | Logs `yieldAdded` on the field |
| `PUT /yields/:id`, `DELETE /yields/:id` | creator, or `fieldwork.manage` | |
| `GET /products` | all | Archived ones included (`archived: true`), with `useCount` |
| `POST /products` | `fieldwork.record` | Whoever records a treatment may add a missing product on the spot |
| `PUT /products/:id`, `DELETE /products/:id` | `fieldwork.manage` | DELETE deletes an unused product and archives one used in treatments or purchases (`{ archived }`) |

Capabilities (`packages/shared/src/core/permissions.ts`): `fieldwork.record` is granted to every role, employees included; `fieldwork.manage` to owner and admin. `canEditFieldRecord()` in `rules.ts` is the "own record or manager" rule both sides use.

## The plant protection record

A spraying can hold what the record must contain (Reg. (EC) 1107/2009 art. 67, Implementing Reg. (EU) 2023/564 and its amendment 2025/2203, Polish ustawa o środkach ochrony roślin art. 35): product name and authorisation number (`products.registrationNo`), date and start time, dose per hectare, treated area, crop, BBCH stage, the field (its parcels have TERYT ids), the reason (`reason`, required by Polish law) and who did it. The form shows these under "Ewidencja oprysku" for a spraying. There is no export yet; the crop list has no EPPO codes yet. See section 9 of [FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md).

## Web

- **`/crops`** (sidebar; on a phone under More): one season at a time (season picker, default `workSeason(today)`: from August, next year's harvest), with three views kept in the URL (`?season=&view=`): fields with their crops and last treatment, the treatment log, the yields. Links to `/products`.
- **A field's page** has "Uprawy i zabiegi": every season with records, plus the current one, newest first: crop chips (managers tap to edit, "Dodaj uprawę" to add), treatments and yields. A record opens for editing when the user may change it.
- **The ticket drawer**: a ticket linked to a field shows its treatments and, for each linked field without one, "Zapisz zabieg: <pole>". When the ticket is done and nothing is recorded yet, this is highlighted with a prompt. The form opens with the field, the ticket and the day the ticket was completed filled in.
- **Owners and admins** see what each treatment's products cost in the treatment lists (from `economics`).
- **Treatment and yield forms** wait for the field's crops before they save, so a quick save cannot drop the crop.
- **Treatment form**: kind as six big buttons (spraying by default), field, date, crop (suggested), area (the crop's area, else the field's `areaHa`; editable), products ("Wybierz środek…" opens the shared `PickerModal` of `core/Pickers.tsx`: the list grouped by kind, the kind this work usually uses first, and with more than six products a search field that finds a product by part of its name; one tap adds the product and closes the picker; dose per hectare and total update each other; "Nowy środek" opens the product form on top), for a spraying the record fields (reason with dictation, start time, BBCH, spray volume), machines as chips, who did it, notes with dictation. After a new harvest it opens the yield form with the field, crop, day and area filled in.
- **Yield form**: field, date, crop, area, what was harvested (main, straw, other), the amount in total or per hectare (the other is shown), unit, moisture.
- Dialogs opened from a dialog: `Modal` stops the submit event, which React would otherwise pass through the portal to the outer form.

Polish words: zabieg (treatment), uprawa (crop), uprawa roli (tillage), siew, nawożenie, oprysk, zbiór, plon, środki (products; the list is "Środki"), sezon named "Zbiór 2027", międzyplon / poplon, jednostka siewna (j.s.).

## Tests

API: `apps/api/test/fieldwork.test.ts` (crops and seasons, treatments with products, machines and tickets, own-record rule, references, deleted fields, yields), `products.test.ts` (list, unit lock, archive, permissions, other farms). Shared: `packages/shared/test/fieldwork-schemas.test.ts`, `fieldwork-rules.test.ts`, `products-schemas.test.ts`, `permissions.test.ts`. Web logic: `apps/web/test/fieldwork.test.ts` (numbers, product lines, what the product picker offers, crop suggestion); labels of every enum in `dictionaries.test.ts`. Browser: `e2e/fieldwork.spec.ts` (product, crop, spraying with two products, yield, field history; a finished ticket asking an employee for the treatment; finding a product in a long list; tap sizes on a phone; quick add). The demo seed has products, crops for two seasons, a harvest with its yield, and an autumn fertilizing, sowing and spraying of winter wheat.

## Not built

KSeF import (step 4); an export of the plant protection record; EPPO codes and a per-farm crop list; recording one treatment on several fields at once; a field's crop rotation shown on the map; nitrogen balance or fertilizing plan.
