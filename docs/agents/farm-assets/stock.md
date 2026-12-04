# Stock levels (magazyn)

How much of each product the farm has: purchased − used in done treatments ± corrections, in the product's unit, with its value at purchase prices, what planned treatments need, warnings with a one-tap fix, and each product's history. A view over data the farm already enters (purchases from [economics.md](economics.md), treatments from [crops-and-treatments.md](crops-and-treatments.md)) plus stock counts and opening stocks. Phase A feature 4 of the roadmap.

## Code

Feature folder `stock` in all three workspaces. It reads `products`, `economics` (purchases, the price rule, the farm's VAT basis) and `fieldwork` (treatments); `products` and `fieldwork` show its numbers on their screens.

| Where | Holds |
|---|---|
| `packages/shared/src/features/stock/` | `enums.ts` (`stockEntryKinds`, `stockMovementKinds`, `stockWarnings`), `schemas.ts` (`stockEntryInput`, `stockMinimumInput`), `types.ts` (`StockDto`, `StockDetailDto`, `StockMovementDto`, `StockPlannedDto`, `StockLayerDto`, `StockValueDto`, `StockEntryDto`), `rules.ts` (`exactQuantity`, `fromExact`, `convertQuantity`, `stockDetail`, `stockSummary`, `stockListed`), `contract.ts` |
| `apps/api/src/features/stock/` | `routes.ts` (the plugin; `stockInputs` gathers products, purchase lines, treatment lines and entries) |
| `apps/web/src/features/stock/` | `StockPage.tsx` (`/stock`), `ProductStock.tsx` (the section on a product's page), `StockParts.tsx` (`StockBadges`, `StateBadge`, `StockNumber`, `StockWarnings`, `useStockFix`, `StockHint`), `StockEntryForm.tsx` (`StockEntryForm`, `StockMinimumForm`), `logic.ts` (quantities, states and tones, fixes, sort and filter, `expectedOn`, warning texts, CSV; unit-tested), `queries.ts` (`useStock`, `useStockDetail`) |

Dialog kinds `stockEntry` (`productId`, `entry` to edit, `entryKind`) and `stockMinimum` in `core/forms.ts`. `ProductPage` shows `ProductStock`; `ProductsPage` shows `StockHint` per product and a "Magazyn" button; `ProductPicker` and `TreatmentProducts` show `StockHint` ("w magazynie: 120 l"). The web `economics` index exports `download` and `useMoney`, the API one `loadSettings`, for this feature.

## Model

Migration `apps/api/drizzle/0010_stock.sql`.

| Table | Notes |
|---|---|
| `stock_entries` | `productId`, `kind` (`opening` or `count`), `date`, `quantity` and `unit` (any unit of the product's kind), `note`, `createdBy`. Farm-owned, deleted for real |
| `products.stockMin` | The minimum (in the product's unit), null for none. Set only through `PUT /stock/:productId/minimum`, so the product form's PUT never touches it |

Nothing else is stored: stock is worked out on every read from `purchase_lines`, `treatment_products` (with their treatments' status, day and field) and `stock_entries`.

## How stock is worked out

All in `stockDetail()` (shared), unit-tested in `packages/shared/test/stock.test.ts`.

- **Exact quantities.** Every quantity becomes an integer (BigInt) number of millionths of its kind's smallest unit (ml, g, seed unit) before anything is added (`exactQuantity`), and is turned back into the product's unit to the millionth (`fromExact`). 0.1 l + 0.2 l is 0.3 l; 1 t bought and 250 kg used leave 750 kg.
- **The timeline.** A product's purchase lines, uses in **done** treatments and entries, by day; within a day an opening stock first, then purchases, then work, then counts; then by creation time.
- **Purchases** add their quantity, converted to the product's unit. A line in a unit that does not convert (none can be saved today: the API refuses it, and units are of the product's kind) is shown in the history, not counted, and flagged (`unconverted`). Lines without a product (an imported KSeF line not matched yet) are not read. Pack sizes ("2 szt." of a 20 l canister) come with the KSeF import.
- **Uses** take off each done treatment's line quantity. Planned treatments are not in stock: they add up to `planned`, with `afterPlanned` = on hand − planned and `shortage` = what the plans need beyond what is on hand (stock below zero counts as none).
- **Entries set the stock** to the quantity entered: an opening stock at the start of its day, a count at the end. The difference from what the records give there is the entry's correction (`change` on its movement, summed in `corrected`). So on hand = purchased − used + corrected. A later missing purchase entered before a count changes the count's correction, not the counted stock.
- **Value (first in, first out).** What is on hand is the newest of what came in: walking back from the last arrival, each purchase line counts with its own price (net or gross by the farm's `costBasis`, gross until chosen, as in economics) for the part still on hand, rounded to the grosz once per part. A surplus from an entry (an opening stock, a count above the records) is priced by the economics price rule (`pickPrice`: the latest purchase on or before its day, else the first after); with no purchase at all it has no price and the value says how much is unpriced. Negative or zero stock is worth 0. `layers` lists the parts (newest first) for the product's page.
- **Warnings**, most urgent first: `negative` (on hand < 0), `expired` (on hand > 0 and the linked register entry is past its use-up date or withdrawn, on the server's today), `shortage` (plans need more than is on hand), `low` (0 ≤ on hand < the minimum), `use_up` (on hand > 0 in the register's sale-off or use-up period; `useUntil` is the date), `unconverted`.
- **Deleted and archived things.** A deleted treatment gives its quantity back; a plan marked done moves from planned to used. A deleted field's uses still count and say the field is deleted. An archived product stays in `GET /stock` while it has something on hand (or missing) or planned; its page always answers. A product with stock entries is archived instead of deleted (`DELETE /products/:id`), and its unit cannot change to another kind (409 `product_unit_locked`).

## API

All under `/api/o/:orgId`.

| Method and path | Who | Notes |
|---|---|---|
| `GET /stock` | all | `StockDto[]` by name: every live product, archived ones as above. `value` is null for whoever lacks `economics.manage` |
| `GET /stock/:productId` | all | `StockDetailDto`: the summary, `movements` (oldest first, each with `change` and `balance`), `plannedUses` (soonest first), `layers`. A product of another farm or unknown: 404. Without `economics.manage`: no `value` or `layers`, and purchase movements without `counterparty`, `documentNo` or `amount` |
| `POST /stock/:productId/entries` | `fieldwork.manage` | `stockEntryInput`: `kind`, `date`, `quantity` (≥ 0), `unit` (of the product's kind, else 400 `unit_mismatch`), `note`. Archived products too (to count one down to zero) |
| `PUT /stock/entries/:id`, `DELETE /stock/entries/:id` | `fieldwork.manage` | Another farm's entry: 404 |
| `PUT /stock/:productId/minimum` | `fieldwork.manage` | `{ minQuantity }`, null to clear |

Who sees what (FR-E8): employees see quantities, movements, plans and warnings, because they load the sprayer and pick products; never a value, price, seller or document number. Entries and minimums are for those who keep the product list (owner, admin).

## Web

- **`/stock` ("Magazyn")**, in the sidebar after Środki and on a phone under Więcej; also a button on `/products` and "Cały magazyn" on a product's page. Figures: products on hand, how many need attention (a tap filters to them), the value with its basis (managers). "Wymaga uwagi": a card per product with warnings, most urgent first, each warning in words with its numbers and its fixes as buttons: "Dodaj zakup" (purchase form with the product, `economics.manage`), "Stan początkowy" / "Policz stan" (entry form, `fieldwork.manage`), "Zobacz środek", "Zakupy". Chips filter by kind and "Tylko wymagające uwagi" (in the URL: `?kind=&attention=1&sort=&dir=`). Phone: a list with the number big on the right, the value under it, badges under the name. Desktop: a table sorted by any column (product, kind, stock, planned, after plans, value, last movement), badges under the name, negative after-plans in red. "Eksport CSV": every product with its figures (value and unpriced quantity only for managers; ";" and decimal comma in Polish).
- **Badges**: red "Stan ujemny", "Po terminie"; amber "Brakuje do planu", "Niski stan", "Zużyj do 31 gru"; blue "Inna jednostka"; grey "Brak"; green "Na stanie".
- **A product's page** has "Magazyn": on hand big, badges, "Inwentaryzacja" (or "Stan początkowy" before any movement) and "Minimum" for managers, bought / used / corrections / planned / after plans / minimum / value, the warnings with their fixes, "Zaplanowane zużycie" (each plan's work, field, day, quantity), "Z czego wartość" (the FIFO parts) and "Historia" newest first (purchase with seller, document and amount for managers; use with the work and field; entries with what was counted, the note and who; each with its change and the stock after it). An entry opens for correcting or deleting.
- **Entry form**: "Stan początkowy" or "Inwentaryzacja" with what each means, the day, the quantity and a unit of the product's kind, a note with dictation; it shows what the records say there ("Według zapisów: 8 l", `expectedOn`) and the correction the entry makes.
- **Treatment form**: the product picker shows "w magazynie: 120 l" beside each product (red when none or negative or expired, amber when low or short), and each product line in the form shows the same.

Polish words: magazyn, stan, na stanie, inwentaryzacja, stan początkowy, korekta, minimum, niski stan, stan ujemny, brakuje do planu, zaplanowane zużycie, wartość (FIFO), okres na zużycie, utylizacja.

## Tests

API `apps/api/test/stock.test.ts` (units converted, exact sums, FIFO value and the net basis, counts and opening stocks with same-day order, edit and delete, an unpriced opening stock, negative and low, a plan marked done, a deleted treatment and a deleted field, archived products and the unit lock, validation, employees never getting values, prices or sellers and 403 on writes, another farm 404). Shared `packages/shared/test/stock.test.ts`. Web `apps/web/test/stock.test.ts` (quantities, states, warning texts, fixes by permission, sort, filter, CSV, what the records say at an entry); labels of the enums in `dictionaries.test.ts`. Browser `e2e/stock.spec.ts` at phone and desktop size (warnings and a purchase from one, the list and the sorted table, CSV, a count with its correction, a minimum, deleting the count; the picker's stock; an employee). The demo seed counts the herbicide (low), plans saltpetre never bought (short) and uses seed wheat whose purchase is missing (negative).

## Not built

Pack sizes for purchase lines in pieces (with the KSeF import); stock per store room or location; batches and their expiry dates; reservations; transfers between farms; sales of products; a stock-taking list to print; stock on a past day; notifications of low stock.
