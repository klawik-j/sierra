# Farm economics: purchases, costs, revenues and the report

What each field and crop earned or lost in a season. Purchases put a price on the products the treatment log uses; other costs (services, fuel, rent, insurance, taxes) and revenues (crop sales, harvest kept and valued, subsidies, other income) are entered against a field, a crop or the whole farm; the report puts it all together per field and per crop, with figures per hectare and a list of what is missing. Step 3 of the plan in [docs/FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md). Owners and admins only: employees see no money anywhere.

## Code

Feature folder `economics` in all three workspaces. It builds on `fieldwork` (crops, treatments, yields), `products` and `fields` (areas).

| Where | Holds |
|---|---|
| `packages/shared/src/features/economics/` | `enums.ts` (`costBases`, `costCategories`, `revenueKinds`, `harvestRevenueKinds`, `documentSources`, `vatRates`, `reportCostKeys`), `money.ts` (grosze arithmetic: `parseMoney`, `moneyInput`, `scaled`, `mulDiv`, `share`, `allocate`, `vatPercent`, `grossOf`, `netOf`, unit kinds and sizes), `schemas.ts` (`money`, `economicsSettingsInput`, `purchaseInput`, `purchaseLineInput`, `costInput`, `revenueInput`), `types.ts` (DTOs, `ReportInput`), `rules.ts` (`amountOf`, `cropKey`, `pickPrice`, `lineCost`, `priceTreatments`, `economicsReport`), `contract.ts` |
| `apps/api/src/features/economics/` | `routes.ts` (the plugin: settings, report, treatment costs), `purchases.ts`, `entries.ts` (costs and revenues), `access.ts` (`loadSettings`, `resolveTarget`, `assertContact`) |
| `apps/web/src/features/economics/` | `EconomicsPage.tsx` (`/economics`), `ReportView.tsx` (totals, VAT basis, gaps, rows), `ReportRow.tsx` (a field or crop row, `BreakdownTable`, `TreatmentCostItem`), `Lists.tsx` (purchases, costs, revenues), `PurchaseForm.tsx`, `CostForm.tsx`, `RevenueForm.tsx`, `FormParts.tsx` (`AmountInput`, `ModeSwitch`, `TargetPick`, `CounterpartyInput`), `amounts.ts` (net/gross on forms), `labels.ts` (`useMoney`, `targetLabel`, `seasonCrops`), `exportCsv.ts`, `TreatmentCost.tsx` (the cost line in treatment lists), `queries.ts` |

Dialog kinds `purchase`, `cost`, `revenue` in `core/forms.ts`. `fieldwork`'s `TreatmentList` shows `TreatmentCost` (a two-way feature dependency; nothing runs at module load). The API exports `fieldAreas` from `fields` and `cropFor`, `findField`, `seasonQuery`, `treatmentDtos` from `fieldwork` for this feature, and its own `loadSettings` for `stock`; the web index exports `download` and `useMoney` for `stock`, whose value of stock on hand uses the purchases' prices and the farm's basis ([stock.md](stock.md)).

## Model

Migration `apps/api/drizzle/0005_economics.sql`: new tables only.

| Table | Notes |
|---|---|
| `economics_settings` | One row per farm: `costBasis` (`net` or `gross`). No row: gross, shown as "not chosen yet" |
| `purchases` | A purchase document: `date`, `counterparty` (seller as written), `contactId` (when it is one of the farm's contacts), `documentNo`, `source` (`manual`; `ksef` from step 4), `sourceRef` (e.g. the KSeF number), `notes` |
| `purchase_lines` | `purchaseId` (cascade), `productId` (null only for an imported line not matched yet), `description` (the line as the document writes it), `quantity` and `unit` (any unit of the same kind as the product's: t or kg for a product in kg), `netAmount`, `vatRate`, `grossAmount`, `position` |
| `costs` | `category`, `date`, `season`, `description`, the target (below), `counterparty`, `contactId`, `documentNo`, `netAmount`, `vatRate`, `grossAmount`, `notes` |
| `revenues` | As costs, with `kind` (`sale`, `valuation`, `subsidy`, `other`) instead of `category`, plus `output`, `quantity`, `unit` for sales and valuations |

- **Money is whole grosze** in `bigint` columns (read as JS numbers) and in every DTO and request. Quantities stay `double precision`, as in step 2. Nothing adds money in floating point: shares are computed exactly in `BigInt` (`mulDiv`, `share`) and rounded half away from zero once, and spreads use `allocate`, whose parts add up to the whole to the grosz.
- **Net and gross are both stored.** The form takes one (net or gross) with a VAT rate and works out the other; an untouched stored amount goes back unchanged. `vatRate` is text ("23", "8", "5", "0", "7rr", "zw", or a KSeF code). Which amount counts is the farm's `costBasis`: an active VAT payer counts net, a flat-rate farmer gross (he cannot reclaim VAT on purchases and keeps the 7% flat-rate refund on sales: VAT act art. 115 with the rate from art. 146ef; see FEATURE-RESEARCH.md §10).
- **Target of a cost or revenue**: `fieldId` (+ optional `cropId` on that field; then the crop's season wins, as for treatments), or `crop` (+ `cropName` for `other`) for every field growing it in the season, or neither for the whole farm. `costs.cropId` and `revenues.cropId` are `on delete set null`: deleting a crop that has no treatments or yields leaves its costs on the field. Correcting a crop's season moves its costs and revenues along; creating a field's only crop of a season attaches that field's costs and revenues without a crop, like treatments and yields.
- **A sale or valuation** names a crop (code, plus name for `other`), what was harvested (`output`), a quantity and a unit (t, dt, kg, pcs), never a field: its price values the whole season's harvest of that crop.
- **Product unit**: a product with purchases can still move between units of the same kind (kg and t) when no treatment uses it, but not to another kind (409 `product_unit_locked`). A product with purchases (or stock entries) is archived, not deleted.

## How the report calculates

`economicsReport()` in `packages/shared/src/features/economics/rules.ts` takes the season's crops, priced treatments, yields, costs and revenues and the areas of the fields they name (`fieldAreas(orgId, ids, season)` from `fields`: the area the season kept when the field's land changed later, else a live field's `FieldDto.areaHa` now and a deleted field's area when it was deleted, and which are deleted; see [field-geometry.md](field-geometry.md)), and returns rows per field and per crop. All of it is unit-tested in `packages/shared/test/economics-rules.test.ts`.

0. **Only work done counts.** Planned treatments are left out before anything is priced (`treatmentCosts` reads `status = done`), so a plan adds no cost, no missing price and no field to the season; once marked done it counts like any record.
1. **The price rule** (`pickPrice`): a product used on a day costs what its latest purchase on or before that day cost; if it was only bought later, the first purchase after the day, marked `later` ("zakup po zabiegu"). Purchases in another kind of unit are skipped. The report shows, for every line, the purchase used: its amount, quantity, unit, date and seller.
2. **Line cost** (`lineCost`): quantity used × the purchase's amount ÷ the purchase's quantity, both converted to the smallest unit of their kind, rounded to the grosz per line. A treatment's cost is the sum of its lines; per hectare is that ÷ the treatment's area, rounded for display only.
3. **No price is not zero**: a line without a purchase adds nothing, is counted in `unpriced` on its row and in the totals, and is listed as a `no_price` gap with the quantity used.
4. **Units of the report**: each crop of the season (area = `crops.areaHa`, else the field's area), plus "no crop" on a field for records without a crop.
5. **Costs and revenues of a field** count there whole (on its crop when one is given). **Of a crop across fields**: spread over that crop's units by hectares; they are direct costs of the crop. **Of the whole farm**: spread over the season's cropped hectares (main crops, and fields with records but no main crop; catch crops take no share) and kept apart: farm-wide costs are `overhead`, so the row shows the margin before them (nadwyżka bezpośrednia) and the result after them. Farm-wide subsidies are spread into revenue the same way. With nothing to spread over, the amount stays in `unassigned` and is listed (`unspread`).
6. **Harvest value**: per season, crop and output (in tonnes, or pieces for bales), the sales and valuations make a pool. Its value is shared out over the fields by their recorded yield. Harvest neither sold nor valued is valued at the pool's average price as `estimate` (shown as a separate line and listed as an `estimated` note). A harvest with no sale or valuation at all adds nothing and is listed (`unsold`). Sales beyond the recorded harvest (or of a crop with no yield recorded) are kept off the fields in `unassigned` and listed (`sold_without_yield`). Yields without a crop cannot be priced and count as `no_crop`.
7. **Rows**: a field row adds up its units; a crop row adds up that crop's units across fields (area = the crop's hectares); records without a crop make a "Bez przypisanej uprawy" row. Totals = every unit plus `unassigned`, so the farm figures always equal the sum of what is shown.
8. **Gaps** also list fields without an area (`no_area`: no per-hectare figures, no share of spread amounts) and fields with records but no crop (`no_crop`).
9. **A deleted field** counts like a live one, with the area it had when it was deleted, so deleting a field changes no figure of a season it has records in: its rows, per-hectare figures and shares, the other fields' shares and the totals stay as they were. It takes part in a season only through its records there (treatments, yields, costs or revenues on it): a crop planned on it alone is left out, so it gets no row and no share. Its row and gaps carry `fieldDeleted`; the web shows "(usunięte)" after its name (also in the CSV), a note in the row's detail, and no "Otwórz pole" or "Ustal uprawę" on its gaps.
   - Where the area comes from: `fields.areaHaAtDeletion`, saved when the field is deleted (`onAssetDelete` in `assets`, `saveAreaAtDeletion` in `fields`), because a deleted field's parcels can later go to another field and be refreshed from the register, which changes their recorded area. Migration `0006_deleted_field_area.sql` saved it for fields deleted before, from what they kept (usable area, else their parcels, else their outline). With nothing saved, `fieldAreas()` reads the same from what was kept.
   - A live field's area is read as it is now, so changing it (a parcel added, a usable area typed) also changes its per-hectare figures and shares in past seasons whose crops have no area of their own.

Not costed (no data to price it yet): labour from tickets' time logs and machine use from `treatment_machines` need hourly rates, which Sierra does not have. Hired labour, contract services and fuel are entered as costs.

## API

All under `/api/o/:orgId`, all `economics.manage` (owner, admin); an employee gets 403 from every one. Nothing about money is added to the product, treatment, crop or yield answers that employees read.

| Method and path | Notes |
|---|---|
| `GET /economics/settings`, `PUT /economics/settings` | `{ costBasis, chosen }` / `{ costBasis }` |
| `GET /economics/report?season=2027` | `EconomicsReportDto`; `season` is required |
| `GET /economics/treatment-costs` | `TreatmentCostDto[]` of done treatments, filtered by `season` and `fieldId` like `GET /treatments` |
| `GET /purchases?productId=` | Newest first, with lines (product name and unit, archived ones included) |
| `POST /purchases`, `PUT /purchases/:id`, `DELETE /purchases/:id` | PUT replaces the lines. Checks products (of the farm; an archived one only if the purchase already had it), the unit kind (400 `unit_mismatch`) and the contact |
| `GET /costs?season=`, `POST /costs`, `PUT /costs/:id`, `DELETE /costs/:id` | Checks the field (live, kind `field`; a deleted one is kept on update), the crop (on that field) and the contact |
| `GET /revenues?season=`, `POST /revenues`, `PUT /revenues/:id`, `DELETE /revenues/:id` | As costs |

## Where step 4 (KSeF) attaches

An imported invoice becomes a `purchases` row with `source = "ksef"`, `sourceRef` = the KSeF number, `counterparty` = the seller's name, `contactId` when the seller's NIP or name matches a contact, `documentNo` and `date`, and one `purchase_lines` row per invoice line: `description` = the line text ("Roundup 360 Plus 20L"), `quantity`, `unit`, `netAmount`, `vatRate` (KSeF code), `grossAmount`. `productId` stays null until the user matches the line; the report and the price rule only read lines with a product. Two things step 4 must add: a unit or pack size conversion for lines in pieces ("szt." of a 20 l canister), and a way to turn a line that is not a product (fuel, a service) into a `costs` row. A unique index on `(org_id, source, source_ref)` would stop double imports. Stock levels ([stock.md](stock.md)) read these two tables as they are: lines without a product are left out, and a line in pieces will need its pack size to count.

## Web

- **`/economics`** (sidebar "Ekonomika"; on a phone under Więcej; only for `economics.manage`), tabs in the URL (`?view=report|purchases|costs|revenues&season=&by=fields|crops`):
  - **Wynik**: the VAT basis (a warning and "Wybierz" until the farm chooses), totals (revenue, costs, result, result per ha) with the farm's full breakdown on demand, "Czego brakuje" with a button for each gap (add a purchase for the product, set the crop, open the field, add a sale), and rows by field or crop: result and result per hectare (and the previous season's per hectare). A row opens to the breakdown in zł and zł/ha, the harvest and its price, each treatment with each product's quantity, cost and the purchase the price came from, and the costs and revenues on it (whole or as a share). "Eksport CSV": the rows with every figure (";" and decimal comma in Polish).
  - **Zakupy**, **Koszty**, **Przychody**: lists that open the forms.
- **Forms**: amounts typed net or gross (default: the farm's basis) with a VAT rate (purchases default 8%, costs 23%, sales 7% RR for a flat-rate farmer); seller or buyer as free text with the farm's contacts offered. A purchase has lines: product (or "+ Nowy środek…"), quantity, unit of the same kind, amount, the line text; the price per unit is shown. A cost or revenue picks "Całe gospodarstwo", "Pole" (then the crop of the field in the season is preselected) or "Uprawa" (across fields). A sale can be typed as a price per unit times the quantity.
- **Treatment lists** (`/crops` log, a field's history, the ticket drawer) show "Koszt środków: …, …/ha" and missing prices to owners and admins; for a treatment on several fields, its fields added up (`TreatmentCost` takes the records' ids). A plan shows none.

Polish words: ekonomika, wynik, przychody, koszty bezpośrednie, nadwyżka bezpośrednia, koszty ogólne, zakup, sprzedaż, wycena, dopłata, netto/brutto, rolnik ryczałtowy, czynny podatnik VAT, "Czego brakuje".

## Tests

API: `apps/api/test/economics.test.ts` (purchases and units, archived products, employee 403 on every endpoint and no prices in what employees read, other farms, cost and revenue targets and seasons, crops moving their costs, settings, a full season's report net and gross, an empty season; a deleted field's figures before and after deleting it, and a season where it only has a planned crop); `economics-planned.test.ts` (planned treatments count only once done); `fields-deleted.test.ts` (a deleted field's figures when its parcel is reused and refreshed, and the migration's saved area); `cli.test.ts` checks the seeded report. Shared: `economics-money.test.ts`, `economics-schemas.test.ts`, `economics-rules.test.ts`, `permissions.test.ts`. Web logic: `apps/web/test/economics.test.ts` (amounts, targets, labels, CSV, a deleted field in the CSV); labels of every enum in `dictionaries.test.ts`. Browser: `e2e/economics.spec.ts` (purchases from a gap, VAT basis, a purchase in tonnes, costs, a sale per tonne, the result per hectare, costs in the treatment log; a deleted field's row, note and gaps; an employee sees none of it). The demo seed has purchases (the seed wheat left unpriced), costs, last season's rapeseed partly sold and direct payments.

## Not built

KSeF import (step 4); labour and machine costs from time logs and machine hours (need hourly rates); a per-farm cost category list; budgets or plans; prices per field for sales (a sale always values the whole crop); currencies other than złoty; multi-season comparison beyond the previous season's result per hectare.
