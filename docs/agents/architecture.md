# Architecture and conventions

How the code is laid out, how a request travels through it, and the patterns every feature follows. Feature files assume you know this.

## Layout: three layers, the same in every workspace

`packages/shared/src`, `apps/api/src` and `apps/web/src` are organised the same way:

| Layer | Folder | Holds | May import |
|---|---|---|---|
| Core | `core/` | What every feature builds on: tenant context, permissions, the API client, the UI kit | Core only |
| Feature | `features/<name>/` | One feature: its endpoints, screens, rules and texts | Core, its own files, and other features through their `index.ts` |
| App | everything else in `src/` | Wiring: `app.ts` and `index.ts` (API), `App.tsx`, `main.tsx` and `app/` (web), `contract.ts` and `index.ts` (shared) | Core, and features through their `index.ts` |

A feature has the same folder name in all three workspaces, so `**/tickets/**` finds all of it: `auth`, `farms`, `team`, `tickets`, `assets`, `fields`, `lpis`, `satellite`, `fieldwork`, `rotation`, `products`, `records`, `economics`, `stock`, `ksef`, `contacts`, `notes`, `worktime`, `files`, `notifications`. The web app also has `dashboard`, `search` and `settings`, which are screens over other features' data, and no `farms` folder: the current farm is part of its core. `apps/api/src/db/` (schema, client, seed, migrations runner) stays outside the layers; `schema.ts` and `client.ts` count as core.

The rules are enforced by `npm run lint` (rule `sierra/boundaries`, in `scripts/eslint/boundaries.js`):

- **Core imports no feature.** If core needs something from a feature, the feature passes it in. Example: a feature tells the files feature who may read its files with `registerFileOwner()` instead of the files code importing tickets, assets and notes.
- **A feature is imported through its index.** `features/<name>/index.ts` lists what other code may use; everything else is private. To use something that is not exported yet, add it to that index. Inside a feature, import its files directly, never its own index.
- **One exception:** the web's dictionaries `core/i18n/pl.ts` and `en.ts` are assembled from each feature's `pl.ts` and `en.ts`.
- `@sierra/shared` is imported by its name only, never by a path inside it.

Keep a source file under about 20 KB: beyond that, the tools agents read files with cut it off. When a screen or a route file grows past it, give a part of it a file of its own in the same folder (as `TicketDrawer.tsx` has `TicketChecklist.tsx`, `TicketComments.tsx` and `TicketTimeLogs.tsx`).

Features do depend on each other (tickets link assets and contacts, a note becomes a ticket). That is fine through an index. Two features importing each other is allowed but costs care: code that runs when a module loads (a top-level constant built from an import) must not use the other feature.

## Shared package (`packages/shared/src`)

Imported as `@sierra/shared` by both apps, straight from source (no build step). Everything is exported from the package's root.

| Path | Holds |
|---|---|
| `core/enums.ts` | `roles`, `locales` |
| `core/permissions.ts` | `capabilities`, `can()`, `OrgSettings`, `Actor` |
| `core/schemas.ts` | Building blocks for request schemas: `text()`, `req()`, `opt()`, `day`, `isoDate`, `id`, `idList`, `email`, `password`; `isCalendarDay()` |
| `core/types.ts` | `ValidationIssue`, `ApiErrorBody`, `OkDto`, `IdDto` |
| `core/contract.ts` | Types that turn a route table into typed calls and handlers (`PathParams`, `RouteArgs`, `ResOf`, ...); `resolveRoute()` |
| `features/<name>/enums.ts` | The feature's value lists and their types |
| `features/<name>/schemas.ts` | zod schemas for its request bodies, and their `z.input` types (`TicketInput`, ...) |
| `features/<name>/types.ts` | Its response shapes (`*Dto`) |
| `features/<name>/rules.ts` | Its permission rules beyond `can()`: `canViewTicket()`, `manageableRoles()`, `canEditWorkDay()` |
| `features/<name>/contract.ts` | Its endpoints, keyed `"METHOD /path/:param"` with `body`, `query` and `res` |
| `contract.ts` | `RootRoutes` and `OrgRoutes`: the features' endpoint tables put together |

Not every feature has every file.

## API (`apps/api/src`)

| Path | Holds |
|---|---|
| `index.ts`, `app.ts` | Start-up; the request hook, the error handler, registering each feature's routes, serving the built web app |
| `core/` | `context.ts`, `errors.ts`, `route.ts`, `session.ts`, `storage.ts`, `activity.ts`, `inject-client.ts` (see Helpers) |
| `features/<name>/routes.ts` | The feature's endpoints as one plugin, `async function <name>Routes(app)`; larger features add files beside it |
| `features/<name>/index.ts` | What other features and `app.ts` may import |
| `db/` | `schema.ts`, `client.ts`, `seed.ts`, `migrate-cli.ts` |

### Request lifecycle

`app.ts` installs one `preHandler` hook for everything under `/api/`:

1. A request that is not GET or HEAD must carry an `X-Requested-With` header, otherwise 403 `csrf`.
2. Paths listed in `PUBLIC_API` (login, register, logout, auth config, `/api/invitations/`, health) skip the rest.
3. The session cookie is resolved to `req.user`; without it 401 `unauthorized`.
4. For `/api/o/:orgId/...` the caller's active membership is loaded into `req.org` (`id`, `name`, `ticketPrefix`, `role`, `settings`). No active membership gives 404.

So a handler under `/api/o/:orgId/` can rely on `req.user` and `req.org`. Use `req.org.id`, not `req.params.orgId`.

### Helpers

| Helper | File | Use |
|---|---|---|
| `orgRoute()`, `rootRoute()` | `core/route.ts` | Register an endpoint from its key in the contract |
| `requireCap(req, cap)`, `allowed(req, cap)` | `core/context.ts` | Throw 403 or test a capability |
| `actorOf(req)` | `core/context.ts` | `Actor` for the shared ticket and work-day rules |
| `pickPresent(parsed, raw)` | `core/context.ts` | PATCH: keep only the keys the client sent |
| `HttpError`, `notFound()`, `forbidden()`, `badRequest(code)` | `core/errors.ts` | Errors with a stable code |
| `logActivity()`, `notify()`, `activityDto()` | `core/activity.ts` | History entries and in-app notifications |
| `storage` | `core/storage.ts` | File storage (local disk or S3) |
| `seal()`, `unseal()`, `secretsReady()` | `core/secrets.ts` | AES-256-GCM for secrets a farm gives Sierra (its KSeF token), with the key from `SECRETS_KEY` |
| `createSession()`, `hashPassword()`, `userFromRequest()` | `core/session.ts` | Passwords and the session cookie |
| `injectClient(app)` | `core/inject-client.ts` | In-process HTTP client with a cookie jar, used by tests and the seed |
| `loadTicket(req, id)`, `visibleTicketIds(req)`, `nextTicketNumber(tx, orgId)`, `createTicket(req, body, alongside?)` | `features/tickets` | Load a ticket the caller may see (else 404); which tickets a restricted employee sees; the next ticket number; create a ticket with every check of `POST /tickets` and more writes in its transaction |
| `findAsset()`, `assertAssetIds()`, `onAssetDelete()`, `onAssetUpdate()` | `features/assets` | Verify assets belong to the farm; let a feature keep what it needs of an asset of a kind in the transaction that deletes it, or act before an edit of it is saved |
| `attachParcel()`, `fieldAreas()`, `recordFields()`, `fieldDtos()`, `setBoundary()`, `findField()` | `features/fields` | Save a parcel in the farm and put it on a field (the seed uses it); the area to calculate with of fields in a season (a past season keeps its area when the land changed later), deleted ones included; fields with their land and parcels as documents show them, deleted ones included; the land of live fields; give a field an outline; a live field of the farm (else 404) |
| `lpisByField()` | `features/lpis` | The declared agricultural parcels of fields (deleted ones too), of a season or all, for the records |
| `findField()`, `cropFor()`, `seasonQuery()`, `treatmentDtos()`, `cropDtos()`, `yieldDtos()`, `insertCrop()` | `features/fieldwork` | A live field; a crop on that field; `season=` from a query; treatments with their products, crops and yields matching a condition (deleted fields' too); add a crop in a transaction, with the records waiting for it |
| `assertProductIds()`, `syncRegister()`, `startRegisterSync()`, `registerInLines()` | `features/products` | Verify products belong to the farm and are not archived; check dane.gov.pl for a newer plant protection register and load it; register entries whose name an invoice line contains |
| `loadSettings()` | `features/economics` | How the farm counts money (net or gross, and whether it chose) |
| `syncFarm()`, `syncIdle()`, `startKsefSync()` | `features/ksef` | Download a farm's purchase invoices from KSeF now; wait for the queue; the daily run |
| `assertContactIds()` | `features/contacts` | Verify contacts belong to the farm |
| `activeMemberIds()`, `listMembers()` | `features/team` | Members of the farm |
| `fileDto()`, `removeOwnerFiles()`, `registerFileOwner()` | `features/files` | Files of a ticket, asset or note |
| `createUser()` | `features/auth` | A new account |
| `createOrganization()`, `signupAllowed()` | `features/farms` | A new farm with its owner and default categories |

### Route conventions

- A feature's endpoints live in `features/<name>/routes.ts` as one plugin function, registered in the list in `app.ts`. A large feature splits them over files beside it (tickets: `comments.ts`, `checklist.ts`, `time.ts`, `categories.ts`) and its `routes.ts` calls those.
- An endpoint is registered from its key in the contract: `orgRoute(app, "POST /tickets/:id/comments", async (req) => ...)` for `/api/o/:orgId/...`, `rootRoute(app, "POST /api/auth/login", ...)` for the rest. The key gives the handler its typed `req.params` and `req.query`, and the handler must return what the contract's `res` says. Route options such as a rate limit go between the key and the handler. `app.get()` and the like are refused by the linter; the one exception is the file download (`GET /files/:id/:variant`, binary).
- `req.body` is `unknown` until it is parsed; `req.query` values are optional strings whatever the contract promises, so validate them.
- Parse the body with the shared schema: `ticketInput.parse(req.body)`. A `ZodError` becomes 400 `validation` with an `issues` array naming each rejected field.
- PATCH uses `pickPresent(schema.partial().parse(req.body), req.body)`. The schemas turn a missing optional field into `null` or a default, so without `pickPresent` a partial update would wipe fields the client never sent.
- Answers: create returns `{ id }`, update and delete return `{ ok: true }`, lists return an array of DTOs. There is no pagination; lists return everything the caller may see.
- Errors: `throw new HttpError(status, code, message)`. The `code` is the contract: the web app translates it through the i18n key `err.<code>`.
- Several writes that belong together go in `db.transaction(async (tx) => ...)`. Helpers that write accept `DB | Tx`.

### Database

- Drizzle ORM. Production runs PostgreSQL; local development and tests run PGlite (embedded PostgreSQL), chosen in `db/client.ts` by `DATABASE_URL` and `PGLITE_DIR`.
- `db/schema.ts` is the source of truth. Columns are written in camelCase and stored in snake_case (`casing: "snake_case"`).
- Ids are `randomUUID()` strings. Timestamps are `timestamptz`. Calendar days (`dueDate`, `work_days.date`, `time_logs.date`, `meter_readings.recordedAt`) are `YYYY-MM-DD` text, compared as strings. A day must exist in the calendar: the schemas refuse `2026-02-31` and `2026-13-01` as `invalid_format`. A day that arrives in the URL or query string instead of the body is checked with `isCalendarDay()` from `@sierra/shared`.
- Farm-owned tables declare the tenant column with the `orgId()` helper (cascade on farm deletion).
- Tickets, assets and contacts are soft-deleted (`deletedAt`); queries add `isNull(table.deletedAt)`. Members are deactivated (`memberships.active`), never removed. Other rows are deleted for real.
- Enum-like columns (`status`, `role`, `kind`) are plain text; the allowed values are enforced by the zod schemas, not the database.
- PostgreSQL cannot store the NUL character in text. The string helpers in `core/schemas.ts` of the shared package (`text()`, and `req`, `opt` and `id` built on it) refuse it as `invalid_format`, so it answers 400 `validation` naming the field instead of failing in the query. Build a new string field from them, not from a bare `z.string()`. Passwords are hashed and exempt. A string that reaches a query without passing a schema (an id in the URL or query string, the fields of an upload) is not covered and still answers 500 with a NUL in it.

### Tests

`apps/api/test/*.test.ts` use `node:test`. Each file runs in its own process on its own in-memory database: it boots the real app with `startApp()` from `test/helpers.ts` and drives it over HTTP with `injectClient`. `c.ok(...)` throws on a non-2xx answer, `c.call(...)` returns `{ status, body }` for asserting failures. `helpers.ts` also has `signUp`, `signIn`, `addMember`, `upload`, `png`, `day(offset)` and `daysLater(days, fn)`, which moves the clock (expired sessions and invitations).

- Test files are named after the feature they cover, `<feature>.test.ts` or `<feature>-<aspect>.test.ts` (`tickets.test.ts`, `tickets-fields.test.ts`), so `**/tickets*` finds them next to the source. `tenancy.test.ts`, `platform.test.ts`, `cli.test.ts` and `rate-limit.test.ts` cut across features. Keep a file under about 20 KB; start a new aspect file instead.
- Most files start from `twoFarms()` in `helpers.ts`: farm A with an owner, an admin and an employee (`ownerA`, `adminA`, `workerA`) and farm B with its own owner, for cross-farm attempts. The tests of one file share that state, so do not depend on a clean database.
- Tests must pass on any date and in any time zone: take dates from `day(offset)`, never a literal "today". A rule that depends on the date is tested with the clock set: `daysLater()` or `mock.timers` inside the test process, and `test/clock.ts` for a command that runs as a child process (`cli.test.ts` runs the seed on 1 March in two time zones with it).
- Tests go through the HTTP API only, never the database or the storage folder, because CI runs the same files a second time on PostgreSQL and the S3 storage driver (`TEST_DATABASE_URL`, `TEST_STORAGE=s3`).
- `packages/shared/test` (`<feature>-schemas.test.ts`, `permissions.test.ts`, `contract.test.ts`) and `apps/web/test` are unit tests of pure logic; `e2e/` are browser tests of the built app. See [platform/web-app-shell.md](platform/web-app-shell.md).

## Web (`apps/web/src`)

| Path | Holds |
|---|---|
| `main.tsx`, `App.tsx` | Providers; the route table, the signed-in gate, loading and error screens |
| `app/` | `Layout.tsx` (navigation; mounts the ticket drawer and search), `FormsProvider.tsx` (every create and edit dialog, the quick-add menu), `MorePage.tsx` |
| `core/` | `api.ts`, `queries.ts`, `org.tsx`, `forms.ts`, `format.ts`, `validation.ts`, `toast.tsx`, `theme.ts`, `Pickers.tsx`, `ContactActions.tsx`, `AvatarStack.tsx`, `Brand.tsx` |
| `core/ui/` | The UI kit, imported as `core/ui` |
| `core/i18n/` | `index.tsx` (`useT()`, `label()`, `translator()`), `pl.ts` and `en.ts` (core texts plus every feature's) |
| `features/<name>/` | The feature's screens, dialogs, badges, `queries.ts` (its query hooks), `pl.ts` and `en.ts` (its texts), `index.ts` |

### Data flow

- `core/org.tsx`: `useOrg()` gives the current farm: `orgId`, `org`, `role`, `user`, `members`, `activeMembers`, `categories`, `can(capability)`, `actor`, `member(id)`, `category(id)`, `switchOrg()`. It is loaded once from `GET /bootstrap`.
- `core/queries.ts`: `useOrgQuery(path, args)` reads a GET endpoint of the contract, such as `useOrgQuery("/tickets/:id", [{ id }])`, under the query key `["org", orgId, path, ...args]`. Each feature wraps it in named hooks in its `queries.ts` (`useTickets`, `useAssets`, `useWorkTime`, ...).
- `useOrgApi()` gives `get`, `post`, `patch`, `put`, `del`, `upload`, `postForm` (a `multipart/form-data` endpoint of the contract, such as the ARiMR import) and `fileUrl` bound to the current farm. A call names the path as the contract writes it, then the path parameters, then the body (or the query, for GET and DELETE): `orgApi.post("/tickets/:id/comments", { id }, { body: text })`, `orgApi.del("/absences", { userId, from, to })`. Endpoints outside a farm go through `rootApi` the same way. The compiler rejects a path, parameter or field the contract does not have.
- `useAct()` wraps a mutation: `await act(() => orgApi.post(...), okMessage?, form?)`. It invalidates every query of the farm, shows a toast on failure (and on success when a message is given), marks rejected form fields, and resolves to `undefined` on failure. Use it for every write instead of hand-written cache updates.
- `core/api.ts`: `api()` is the transport under those clients: it adds the CSRF header and throws `ApiError(status, code, message, issues)`. Do not call it with a hand-written path.

Screens that open dialogs, the ticket drawer, forms, translation and styling are described in [platform/web-app-shell.md](platform/web-app-shell.md).

## Adding a feature: checklist

Use one folder name in all three workspaces.

1. `packages/shared/src/features/<name>/`: `enums.ts`, `schemas.ts` (with the `z.input` types), `types.ts` (DTOs), `rules.ts` if it has rules of its own, `contract.ts` (its endpoints), `index.ts` (`export *` of those). Add the folder to `packages/shared/src/index.ts` and its route table to `OrgRoutes` in `packages/shared/src/contract.ts`. A new capability goes in `core/permissions.ts`.
2. `apps/api/src/db/schema.ts`: table with `orgId()`, then `npm run db:generate`.
3. `apps/api/src/features/<name>/routes.ts`: a plugin whose handlers are registered with `orgRoute`, check the capability, validate references against the farm and filter on `req.org.id`. Export it from the feature's `index.ts` and add it to the list in `apps/api/src/app.ts`.
4. `apps/api/test/<name>.test.ts`: the happy path, a permission failure and a cross-farm attempt.
5. `apps/web/src/features/<name>/`: `queries.ts`, the page, the form, `pl.ts` and `en.ts` (add both to `core/i18n/pl.ts` and `en.ts`), `index.ts`.
6. Wiring in the app layer: a route in `App.tsx`, navigation entries in `app/Layout.tsx` (and `app/MorePage.tsx` for phones), and for a dialog a kind in `core/forms.ts` plus a render line in `app/FormsProvider.tsx`.
7. `e2e/<name>.spec.ts`: a browser test of the new screen's main path, on both layouts.
8. A context file in `docs/agents/` and a row in `AGENTS.md`.
