# The plant protection product register and label checks

The ministry's official register of plant protection products (Rejestr środków ochrony roślin, MRiRW), kept current inside Sierra from dane.gov.pl; farm products linked to its entries; label checks in the treatment form; EPPO codes of the crop list. Part of the `products` and `fieldwork` features: read [crops-and-treatments.md](crops-and-treatments.md) first. Sources and what was tested: section 12 of [FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md).

## Code

| Where | Holds |
|---|---|
| `packages/shared/src/features/products/` | `enums.ts` (`registerStatuses`, `registerDoseUnits`), `types.ts` (`RegisterProductDto`, `RegisterUseDto`, `RegisterEntryDto`, `RegisterInfoDto`; `ProductDto.register`, `ProductDto.registerSuggestion`), `schemas.ts` (`productInput.registerId`), `register.ts` (`foldText`, `parseLabelDose`, `registerStatusAt`, `registerUseUntil`, `doseInUnit`, `registerUnit`, `registrationKey`), `contract.ts` (the `/register` endpoints) |
| `packages/shared/src/features/fieldwork/` | `enums.ts` (`cropEppoCodes`), `label.ts` (`cropRegisterNames`, `usesForCrop`, `highestDose`, `labelCheck`, `LabelIssue`) |
| `apps/api/src/features/products/` | `register.ts` (the read endpoints, `registerSuggestions` for unlinked products), `register-sync.ts` (`syncRegister`, `startRegisterSync`, `importRegister`, `latestRegister`), `xlsx.ts` (a small streaming XLSX reader: zip directory, shared strings, rows of the first sheet), `routes.ts` (linking on `POST`/`PUT /products`) |
| `apps/api/src/index.ts` | Calls `startRegisterSync()` once the server listens |
| `apps/web/src/features/products/` | `RegisterSearch.tsx` (`RegisterSearch`, `RegisterResults`, `RegisterHit`), `RegisterParts.tsx` (`RegisterBadge`, `useStatusText`, `statusDay`, `Highlight`, `RegisterNote`, `RegisterFacts`, `LabelUses`, `LabelNote`), `ProductPicker.tsx`, `ProductPage.tsx`, `ProductForm.tsx` (`fromRegister`), `queries.ts` (`useRegisterInfo`, `useRegisterSearch`, `useRegisterEntry`) |
| `apps/web/src/features/fieldwork/` | `LabelChecks.tsx` (`LineLabel`, `LabelSheet`, `issueText`), `TreatmentProducts.tsx` (`lineDose`), `CropForm.tsx` (the EPPO code under the crop) |

## Model

| Table | Notes |
|---|---|
| `register_products` | Global, no `org_id`. `id` (the register's `id_sor`, lower case without braces, stable from month to month), `name`, `registrationNo`, `registrationKey` (`registrationKey()`, to match a farm's number), `kind` (the register's Polish word), `holder`, `substances`, `authorisedUntil`, `saleUntil`, `useUntil`, `withdrawnOn` (the first register without it), `unit` (what most of its labels dose in), `labelUrl`, `search` (folded name, number and substances) |
| `register_uses` | `productId`, `position`, `crops` (comma-separated register names), `pests`, `dose` (text), `maxDose` and `doseUnit` (`parseLabelDose()`; null when the text is not plain), `timing`, `method`, `grp`, `minorUse`, `combined` |
| `register_state` | One row: `dataDate` (the day the register describes), `loadedAt`, `checkedAt`, `error` (of the last check), `products`, `uses` |
| `products.registerId` | The entry a farm product is; plant protection only; no foreign key |

Migration `apps/api/drizzle/0009_products_register.sql`. The register is the only data in Sierra without a farm: nobody writes it but the import.

## Behaviour

- **The register.** The ministry publishes it monthly on dane.gov.pl (dataset 550: "rejestr podstawowy" and "rejestr zastosowań", XLSX). `startRegisterSync()` (called by `src/index.ts`, not by `buildApp`, so tests and the seed never start it) runs `syncRegister()` `SOR_SYNC_DELAY_MS` after start (30 s) and every `SOR_SYNC_HOURS` (6): it reads the list of files at `SOR_API_URL` (`https://api.dane.gov.pl/1.4`), takes the newest month that has both, and only when it is newer than `register_state.dataDate` downloads them (40 MB cap, 60 s timeout), reads them row by row (`xlsx.ts`) and replaces the register in one transaction: products upserted, their uses replaced, products missing from the new month marked `withdrawnOn` and kept with their last uses. A file without the expected columns, or with fewer than half the products loaded, is refused. Failures are logged and stored in `register_state.error`; the loaded register stays. `SOR_SYNC=off` turns it off. No snapshot ships: until the first load `GET /register` has no date.
- **Linking.** A farm product links to an entry by `registerId` (plant protection only; another kind is saved unlinked). Picking an entry copies name, unit, number and substance (`fromRegister`); a product being linked later keeps its name and unit. `GET /products` adds the entry (`register`) and, for unlinked live plant protection products, `registerSuggestion`: the entry with the same `registrationKey`, else the same folded name, listed ones first.
- **Label checks** (`labelCheck()`, shared, run in the browser): status on the treatment's day (`registerStatusAt`: authorised, sale-off, use-up, expired, withdrawn; the last two are warnings, the middle two a note with the use-up date); each crop of the fields against the label's uses (`usesForCrop` through `cropRegisterNames`; a crop with no names is not checked); the dose against the highest maximum of the crop's uses, only when every one of them has a readable maximum and the units convert (l/ml, kg/g/t); on a crop the label does not cover, the dose against the highest of any use. Nothing blocks saving.

## API

All under `/api/o/:orgId`, for every member.

| Method and path | Who | Notes |
|---|---|---|
| `GET /register` | all | `RegisterInfoDto`: the register's date, when it was loaded, counts |
| `GET /register/products?q=` | all | Entries whose folded name, number and substances contain every word of `q` (up to 6 words; LIKE wildcards literal); names starting with the words first, then names containing them, then by number, then the rest; expired and withdrawn ones after the others; at most 30. Fewer than one word: `[]` |
| `GET /register/products/:id` | all | `RegisterEntryDto` with every use in the register's order; unknown 404 |

The register's endpoints sit under the farm's path like every other one (membership checked, another farm 404) but read the same global data for every farm.

## Web

- **`/products`** lists the farm's products with the register's status as a badge (W rejestrze, Sprzedaż do, Stosowanie do, Po terminie stosowania, Wycofany z rejestru), "Do połączenia z rejestrem" for an unlinked one with a suggestion, and the register's date. A row opens **`/products/:productId`**: the farm's data, the register's card (kind, number, substances, producer, dates, link to the ministry's label pages, the register's date) and the label's uses as cards, filtered by chips of the farm's crops of this season ("Pszenica ozima (1)") or all; an unlinked plant protection product shows its suggestion with "Połącz z rejestrem" (managers) or "Znajdź w rejestrze" (opens the form).
- **Product form**: kind first; for a plant protection product a register search (focused for a new one; two letters and up, matches marked, status badge, Enter does not submit), picking fills the form and shows the linked entry with "Zmień" and "Odłącz"; an unlinked product shows its suggestion above. The rest of the form is as before, so a fertilizer or own mix is typed in.
- **Treatment form**: products ("Wybierz środek…", or "Wyszukaj środek…" when the list is empty, opens `ProductPicker`: a search field, the farm's list grouped by kind, the kind this work usually uses first, filtered by part of the name; from two letters on, the register's matches below, where a tap adds the product to the farm's list and to the treatment (one already on the list is picked from it); one tap adds the product and closes the picker; dose per hectare and total update each other; "Nowy środek" opens the product form on top). Under each line of a linked product `LineLabel` shows the label check for the fields' crops, the day and the line's dose (typed, or worked out from a total): red warnings (crop not covered, dose above the label, past the use-up date, withdrawn), an amber note in the sale-off or use-up period, a green "Zgodnie z etykietą: …" when all is well, and "Etykieta", which opens the label's uses for those crops ("Wszystkie (n)" for every use). An unlinked plant protection product says its label is not checked. Marking a plan done checks the same way.
- **Stock** ([stock.md](stock.md)): a linked product still in stock past its use-up date, or withdrawn, is a red warning on the stock screen and its page; in the sale-off or use-up period an amber "Zużyj do …".
- **EPPO codes**: the crop form shows "Kod EPPO: TRZAW (do ewidencji zabiegów)" under the crop.

## Environment

`SOR_API_URL` (default `https://api.dane.gov.pl/1.4`), `SOR_SYNC` (`off` turns the checks off), `SOR_SYNC_DELAY_MS` (first check after start, default 30 000), `SOR_SYNC_HOURS` (default 6). The server needs outbound internet to dane.gov.pl, as it does to GUGiK.

## Tests

API `apps/api/test/products-register.test.ts`, with `products-register-fake.ts` (a stand-in for dane.gov.pl) and `products-fixtures/` (eight real products of the November 2026 register with all their uses, and a December cut without Mepcy and with Tebu 250 EW extended; made from the real files with openpyxl): loading, a newer month, withdrawn products, failures and bad files, search order, linking, suggestions, permissions, other farms, `CropDto.eppoCode`. Shared `packages/shared/test/products-register.test.ts` and `fieldwork-label.test.ts`. Web `apps/web/test/products-register.test.ts`. Browser `e2e/products-register.spec.ts`; `e2e/register.mjs` serves the November cut and the server loads it as it starts.

## Not built

Label checks of the number of applications per season, the pre-harvest interval and tank mixes (the register has them as text only); the label documents ("rejestr kart") and hazard classes (dataset 981); the ministry's list of withdrawn products (dataset 1262); label warnings in the treatment log; a bundled snapshot for a server without internet.
