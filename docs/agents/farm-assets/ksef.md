# KSeF purchase invoice import

Purchase invoices of the farm (it is the buyer, "Podmiot2") downloaded from KSeF, the ministry's National e-Invoice System, into an inbox; each line becomes a purchase line of a farm product (priced, and counted in stock), a cost of a category, or nothing. Phase B feature 4 of the roadmap (step 4 of [docs/FEATURE-RESEARCH.md](../../FEATURE-RESEARCH.md), findings in §18). Owners connect; owners and admins work the inbox; employees see nothing of it (FR-E8).

## Code

Feature folder `ksef` in all three workspaces. It writes `economics`' tables (`purchases`, `purchase_lines`, `costs`), reads `products` (and the register, through `registerInLines()` of the API's `products` index) and `contacts`.

| Where | Holds |
|---|---|
| `packages/shared/src/features/ksef/` | `enums.ts`, `fa.ts` (`parseFa`: the FA(3) XML read into `FaInvoice`, amounts exact in grosze; uses the `lpis` XML reader), `units.ts` (`invoiceUnit`, `packInText`, `lineUnitFits`, `purchaseQuantity`), `matching.ts` (`lineKey`, `costCategoryOf`, `productInLine`, `packFor`, `suggestLine`), `corrections.ts` (`planCorrection`, `changedAmounts`, `changedCost`), `schemas.ts` (`isNip`, `nip`, `ksefToken`, `tokenNip`, `tokenExpiry`, `tokenReference`, `ksefConnectInput`, `ksefApproveInput`), `types.ts`, `contract.ts` |
| `apps/api/src/core/secrets.ts` | `seal`, `unseal`, `secretsReady`, `needsReseal`: AES-256-GCM for secrets farms give Sierra |
| `apps/api/src/features/ksef/` | `config.ts` (environment), `client.ts` (KSeF API 2.0: public keys, sign-in with a token, token status, export), `package.ts` (parts decrypted as they stream into a temporary file; ZIP read entry by entry from disk), `sync.ts` (the queue, `syncFarm`, the daily run `startKsefSync`), `routes.ts` (status, connect, disconnect, sync, inbox, invoice), `approve.ts` (approve, ignore, reopen, corrections), `invoices.ts` |
| `apps/web/src/features/ksef/` | `KsefConnection.tsx` (Settings panel), `InvoicesView.tsx` (Ekonomika → Faktury), `InvoicePage.tsx` (`/economics/invoices/:id`), `LineDecision.tsx`, `logic.ts` (choices, problems, pack preview, connection state; unit-tested), `queries.ts`, `pl.ts`, `en.ts` |
| `apps/api/test/ksef-fake.ts`, `apps/api/test/ksef-fixtures/` | The KSeF stand-in (also run by `e2e/server.mjs` through Node's type stripping) and FA(3) invoices that the real TEST environment accepted |

## KSeF itself

- **Environments**: production `https://api.ksef.mf.gov.pl/v2` by default (`KSEF_URL`); the ministry's TEST `https://api-test.ksef.mf.gov.pl/v2` (`KSEF_TEST_URL`) only for farms in `KSEF_TEST_ORGS` (ids, comma-separated; production sets it through the Terraform variable `ksef_test_orgs` in `infra/production.auto.tfvars`) or with `KSEF_ALLOW_TEST=true` (dev, browser tests). Such a farm's owner sees a "Środowisko KSeF" switch; nobody else does, and the API refuses `environment: "test"` with 403 `ksef_test_not_allowed`.
- **Signing in** (`client.ts` `signIn`): `POST /auth/challenge`, then `POST /auth/ksef-token` with `token|timestampMs` encrypted RSA-OAEP-SHA256 with the ministry's `KsefTokenEncryption` key (`GET /security/public-key-certificates`, kept 6 h), then `GET /auth/rev2/{ref}` until it is not 100 (450: the token's fault, read from its details: expired, revoked, another NIP, invalid; 415: no permission), then `POST /auth/token/redeem`. KSeF answers 202 to any token: refusals only show in the status. Every sync signs in afresh and ends with `DELETE /auth/sessions/current`.
- **Downloading** (`exportPurchases`): `POST /invoices/exports` for `Subject2`, `dateType: PermanentStorage`, `restrictToPermanentStorageHwmDate: true`, with a fresh AES-256 key (RSA-wrapped with the `SymmetricKeyEncryption` key) and IV; `GET /invoices/exports/{ref}` until done (420: nothing complete after the window's start). Parts are AES-256-CBC each, downloaded without auth from their URLs, decrypted as they arrive and joined into one ZIP of `{ksefNumber}.xml` and `_metadata.json`. An empty export has no parts.
- **High Water Mark**: the connection's `hwm` is where the next export starts. A cut package (`isTruncated`) goes on from its `lastPermanentStorageDate`; a backfill longer than a month is exported a month at a time (`to` set), so no package is large; the last window runs without `to`, up to KSeF's `permanentStorageHwmDate`, which becomes the new `hwm`. On TEST the HWM trails the clock by about 2 minutes. Each invoice is kept once: unique `(org_id, ksef_number)`.
- **Limits**: KSeF allows 20 exports an hour per farm (context and IP) and asks for 15 minutes between syncs. A sync starts at most 12 exports (`KSEF_MAX_EXPORTS`); a manual sync within 15 minutes of the last answers 429 `ksef_sync_too_soon`; a 429 from KSeF with `Retry-After` up to 60 s is waited out (three times), a longer one fails the sync (`ksef_rate_limited`).
- **Lightweight**: one farm at a time (an in-process queue); the package goes to a temporary file, not memory, and is read one invoice at a time; at most `KSEF_MAX_PACKAGE_MB` (200) per package.
- **The daily run**: `startKsefSync` (from `src/index.ts` only; `KSEF_SYNC=off` turns it off) looks every hour, first after `KSEF_SYNC_DELAY_MS` (2 min), for connected farms whose last sync is `KSEF_SYNC_HOURS` (24) old and not waiting for a new token, and queues them.

## Model

Migration `apps/api/drizzle/0014_ksef.sql`.

| Table | Notes |
|---|---|
| `ksef_connections` | One per farm: `nip`, `environment`, the token sealed (`tokenCipher`, `tokenNonce`, `tokenKeyId`; bound to `ksef:<orgId>`), `tokenRef` (its reference number, not secret), `tokenValidTo`, `syncFrom`, `hwm`, `state` (`ok`, `error`, `reconnect`), `error` and `errorDetail` (KSeF's words), `lastSyncAt` (the last attempt), `lastSyncCount` |
| `ksef_invoices` | `ksefNumber` (unique per farm), `environment`, `kind` (`RodzajFaktury`, or `other` for a form Sierra does not read), `number`, `issueDate`, `deliveryDate`, seller and buyer, `currency`, net/VAT/gross in grosze, `corrects` (a correction's original KSeF number), `correctionReason`, `readError`, `xml` (as KSeF keeps it, for audit and `GET .../xml`), `status` (`new`, `approved`, `ignored`), `purchaseId` (set null when the purchase is deleted), who and when decided |
| `ksef_invoice_lines` | The lines as written (`description`, `code`, `unit`, `quantity`, `unitPrice`, net, gross, `vatRate`, `before` for a correction's state-before row) and, once approved, what each became: `action`, `productId`, `packSize`, `packUnit`, `costCategory`, `purchaseLineId`, `costId` |
| `ksef_mappings` | Remembered decisions per `(org, sellerNip, lineKey)` |
| `purchases` | New unique index `(org_id, source, source_ref)`: one purchase per KSeF number |

The token key: `SECRETS_KEY` (32 bytes, base64 or hex). Production: the SSM SecureString `/sierra/secrets-key` that Terraform makes (`infra/secrets.tf`), written into `/etc/sierra.env` by `install-release.sh`. Its id is the first 8 bytes of its SHA-256; after a rotation the old key goes into `SECRETS_KEY_PREVIOUS` and each farm's token is sealed again at its next sync. A token whose key is gone puts the farm in `reconnect` (`ksef_secrets_lost`). Without a key in production nothing is stored (503 `ksef_secrets_unavailable`); outside production a key is made up (`.data/secrets.key`, or memory for a throwaway database).

## Turning an invoice into records

- **Suggestions** (`suggestLine`, made when the invoice is opened): the farm's decision for the same seller and line text, else for the same text from another seller (newest), else a live farm product whose whole name is in the line (longest), else a register product whose name is (offered as "Dodaj …"), else a cost category from words (fuel: olej napędowy, ON, AdBlue; repairs; drying; services; rent; insurance; tax), else nothing. A product line's pack size: none when the invoice's unit converts to the product's (t → kg, m³ → l, dt → kg, j.s. → su), else the remembered one, else the last size written in the text ("Roundup 360 Plus 5L" → 5 l).
- **Approving** (`POST /ksef/invoices/:id/approve`, `ksefApproveInput`): every line needs a decision (`ksef_line_undecided`). Product lines need a quantity the product counts in (`ksef_line_quantity`) and a live farm product; a line with a negative amount can only be left out (`ksef_line_negative`). One transaction makes one purchase (`source "ksef"`, `sourceRef` = KSeF number, `date` = the delivery day when given else the issue day, `counterparty` = seller, `contactId` = the chosen contact (the API suggests a live contact whose name or company equals the seller's), `documentNo`) with a line per product line: the line's text, quantity in its own unit when it converts, else packs × pack size in the pack's unit (4 szt. × 5 l = 20 l), the line's net, gross and VAT code. Each cost line becomes a `costs` row of its category for the whole farm, `season` = `workSeason(day)`, notes "KSeF <number>". `remember` (default on) stores the decisions.
- **Which amount counts** follows the farm's VAT basis (`economics_settings`): both are stored.
- **Leaving out** and **reopening**: an ignored invoice goes back with `reopen`; reopening an approved one deletes its purchase and costs and clears the decisions, unless an approved correction depends on it (409 `ksef_corrected`).
- **Corrections** (`KOR`, `KOR_ZAL`, `KOR_ROZ`): approved only after their original (409 `ksef_original_not_approved`); they change what the original became instead of making records of their own. Rows are grouped by line text (or line number when a row has none); before rows (`StanPrzed`) subtract, the others add, so "before and after" and "difference only" corrections read the same. A change to a product line scales its purchase line by the same ratio (unit or pack size) and changes its amounts; a line left with nothing is removed, and a purchase left with no lines is deleted; a change to a cost line changes the cost (removed at zero); below zero is refused (409 `ksef_correction_invalid`). Items the original does not have are decided like lines (added to the original's purchase, or a purchase of the correction). An approved correction is final (`ksef_correction_final`).
- **Not approvable**: an invoice that is not FA (FA_RR, PEF, a broken file; `readable: false`, 409 `ksef_unreadable`), and one not in złoty (409 `ksef_currency`): they can only be left out.

## API

All under `/api/o/:orgId`.

| Method and path | Who | Notes |
|---|---|---|
| `GET /ksef` | `economics.manage` | `KsefStatusDto`: connected, `secretsReady`, `testAllowed`, NIP, environment, state, error, `tokenValidTo`, `syncFrom`, `syncedTo` (HWM), last sync and count, `syncing`, `nextSyncAt`, `inbox` |
| `PUT /ksef` | `org.manage` | `{ nip, token, environment, from }`. Checks the NIP's checksum, the token's form and its NIP, `from` not ahead, then signs in to KSeF (400 with the token's error code, 502 `ksef_unavailable`/`ksef_failed`, 429), reads `validTo` (`GET /tokens/rev2/{ref}`, which a read-only token may read; else the token's `exp-` part), seals and stores it, and queues the first sync. Reconnecting the same NIP keeps the HWM unless an earlier `from` is asked for. Rate-limited (`KSEF_RATE_LIMIT`, 10/min) |
| `DELETE /ksef?invoices=all` | `org.manage` | Forgets the token; with `invoices=all` also the invoices and remembered decisions (purchases and costs stay). The token cannot be revoked from Sierra (it only reads): the UI asks the owner to revoke it in KSeF |
| `POST /ksef/sync` | `economics.manage` | Queues a sync; 409 `ksef_not_connected`, `ksef_reconnect`; 429 `ksef_sync_too_soon` |
| `GET /ksef/invoices?status=` | `economics.manage` | Summaries, newest issue day first |
| `GET /ksef/invoices/:id` | `economics.manage` | `KsefInvoiceDto` with lines, suggestions (new invoices), the suggested contact, a correction's plan (`changes`, `unmatched`), `correctedBy`, `costIds` |
| `GET /ksef/invoices/:id/xml` | `economics.manage` | `{ fileName, xml }` |
| `POST /ksef/invoices/:id/approve`, `/ignore`, `/reopen` | `economics.manage` | As above; another farm's invoice: 404 |

## Web

- **Settings → "KSeF – faktury zakupu"** (owner only, anchor `#ksef`): not connected: how to get a token step by step (link to `ap.ksef.mf.gov.pl`, permission "Przeglądanie faktur" only, the longest validity, no approval needed after a Profil Zaufany or signature login), the token (the NIP and expiry are read from it as it is pasted), the NIP, "Pobieraj faktury od" (default 1 January), the environment switch for allowed farms. Connected: state badge, NIP, last download and count, complete up to, token valid until (warning within 30 days), KSeF's error, "Faktury do zatwierdzenia: n", "Nowy token", "Rozłącz" (with "Usuń też pobrane faktury").
- **Ekonomika → Faktury** (`?view=invoices&status=new|approved|ignored|all`): the connection in one card with "Pobierz faktury" (polls while syncing, re-reads the list when done), chips with the inbox count, rows (seller, number, day, lines, badges Korekta/Nieczytelna/currency/TEST, the amount in the farm's basis). Not connected: an empty state with "Połącz z KSeF" for the owner.
- **`/economics/invoices/:id`**: facts, the correction's effect, the lines each with its suggestion, a three-way choice (Środek / Koszt / Pomiń), the product picker (farm list and register; "+ Nowy środek"; "Dodaj „…”" for a register suggestion), the pack size ("1 szt. = [5] [l]") with what it adds to stock and the price per unit, the cost category; "Zapamiętaj wybory"; "Zatwierdź" (disabled until every line is decided; sticky on a desktop, at the end on a phone), "Pomiń fakturę", "Pobierz XML"; approved: what each line became, "Zobacz zakup", "Zobacz koszty", "Cofnij zatwierdzenie".

Polish words: KSeF, token, faktura zakupu, korekta (faktura korygująca), stan przed korektą, pozycja, środek, koszt, pomiń, zatwierdź, opakowanie, numer KSeF, nabywca, sprzedawca.

## Tests

API: `apps/api/test/ksef.test.ts` (status and permissions, validation before KSeF is called, refused tokens, the token encrypted in the database and its round trip, the first sync, HWM and deduplication, reconnecting, filters, employees 403 everywhere, the XML, another farm 404, an expired token, KSeF down, 429, a failed export, a part that fails, the 15-minute rule, the test environment, disconnecting, no key in production), `ksef-approve.test.ts` (suggestions, validation, the purchase, costs and stock, remembered decisions, ignore and reopen, corrections: before/after, new items, a whole line taken back, too much taken off; unreadable, euro, negative lines), `ksef-sync.test.ts` (month windows, cut and multi-part packages, 420 and empty exports, broken packages, timeouts, refusals, key rotation and a lost key, the made-up dev key, the daily run). Shared: `packages/shared/test/ksef.test.ts` (FA(3) parsing on the fixtures, amounts, units and packs, matching, corrections, NIP and token, decisions). Web: `apps/web/test/ksef.test.ts`; labels in `dictionaries.test.ts`. Browser: `e2e/ksef.spec.ts` at phone and desktop size (connect with a token, the sync, a pack size, approve, the correction, the purchase in economics, stock in litres and the fuel cost; leaving out and taking back, an admin, an employee, disconnecting).

## Not built

Signing in with a KSeF certificate instead of a token; revoking the token from Sierra; notifications of new invoices or an expiring token (the screens show it); editing or forgetting remembered decisions (the next approval overwrites them); FA_RR (VAT RR) and PEF invoices; invoices in other currencies; a cost line targeted at a field or crop at approval (edit the cost afterwards); approving several invoices at once; the farm as seller (Podmiot1) or third party.
