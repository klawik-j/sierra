# Architecture and conventions

How a request travels through the code, and the patterns every feature follows. Feature files assume you know this.

## Shared package (`packages/shared/src`)

Imported as `@sierra/shared` by both apps, straight from source (no build step).

| File | Holds |
|---|---|
| `enums.ts` | Value lists and their types: roles, ticket statuses, priorities, asset kinds and types, file tags, contact categories, day kinds, notification types |
| `permissions.ts` | `capabilities`, `can()`, `OrgSettings`, ticket access helpers, `manageableRoles()`, `canEditWorkDay()` |
| `schemas.ts` | zod schemas for every request body; `isCalendarDay()` |
| `types.ts` | Response shapes (`*Dto`), `ValidationIssue`, `ApiErrorBody` |

## API (`apps/api/src`)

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
| `requireCap(req, cap)`, `allowed(req, cap)` | `lib/context.ts` | Throw 403 or test a capability |
| `actorOf(req)` | `lib/context.ts` | `Actor` for the shared ticket and work-day helpers |
| `pickPresent(parsed, raw)` | `lib/context.ts` | PATCH: keep only the keys the client sent |
| `HttpError`, `notFound()`, `forbidden()`, `badRequest(code)` | `lib/errors.ts` | Errors with a stable code |
| `loadTicket(req, id)`, `touchTicket()` | `lib/tickets.ts` | Load a ticket the caller may see (else 404); bump `updatedAt` |
| `findAsset()`, `assertAssetIds()` | `routes/assets.ts` | Verify assets belong to the farm |
| `assertContactIds()` | `routes/contacts.ts` | Verify contacts belong to the farm |
| `activeMemberIds()`, `listMembers()` | `routes/orgs.ts` | Members of the farm |
| `logActivity()`, `notify()` | `lib/activity.ts` | History entries and in-app notifications |
| `storage` | `lib/storage.ts` | File storage (local disk or S3) |
| `injectClient(app)` | `lib/inject-client.ts` | In-process HTTP client with a cookie jar, used by tests and the seed |

### Route conventions

- One file per area in `routes/`, exporting `async function xRoutes(app)`, registered in `app.ts`.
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
- PostgreSQL cannot store the NUL character in text. The string helpers in `schemas.ts` (`text()`, and `req`, `opt` and `id` built on it) refuse it as `invalid_format`, so it answers 400 `validation` naming the field instead of failing in the query. Build a new string field from them, not from a bare `z.string()`. Passwords are hashed and exempt. A string that reaches a query without passing a schema (an id in the URL or query string, the fields of an upload) is not covered and still answers 500 with a NUL in it.

### Tests

`apps/api/test/*.test.ts` use `node:test`. Each file runs in its own process on its own in-memory database: it boots the real app with `startApp()` from `test/helpers.ts` and drives it over HTTP with `injectClient`. `c.ok(...)` throws on a non-2xx answer, `c.call(...)` returns `{ status, body }` for asserting failures. `helpers.ts` also has `signUp`, `signIn`, `addMember`, `upload`, `png`, `day(offset)` and `daysLater(days, fn)`, which moves the clock (expired sessions and invitations).

- `api.test.ts` holds the original suites. Its `before` hook creates farm A (`ownerA`, `adminA`, `workerA`) and farm B (`ownerB`); suites share that state, so do not depend on a clean database. The other files cover one area each.
- Tests must pass on any date and in any time zone: take dates from `day(offset)`, never a literal "today". A rule that depends on the date is tested with the clock set: `daysLater()` or `mock.timers` inside the test process, and `test/clock.ts` for a command that runs as a child process (`cli.test.ts` runs the seed on 1 March in two time zones with it).
- Tests go through the HTTP API only, never the database or the storage folder, because CI runs the same files a second time on PostgreSQL and the S3 storage driver (`TEST_DATABASE_URL`, `TEST_STORAGE=s3`).
- `packages/shared/test` and `apps/web/test` are unit tests of pure logic; `e2e/` are browser tests of the built app. See [platform/web-app-shell.md](platform/web-app-shell.md).

## Web (`apps/web/src`)

| Folder | Holds |
|---|---|
| `pages/` | One component per route (`App.tsx` has the route table) |
| `features/` | Dialogs and larger pieces used from several pages: forms, ticket drawer, search |
| `components/` | UI kit (`ui.tsx`), domain badges (`domain.tsx`), layout, photos, pickers, contact actions |
| `lib/` | API client, query hooks, farm context, i18n, formatting, validation, toast, theme |
| `i18n/` | `pl.ts` and `en.ts` |

### Data flow

- `lib/org.tsx`: `useOrg()` gives the current farm: `orgId`, `org`, `role`, `user`, `members`, `activeMembers`, `categories`, `can(capability)`, `actor`, `member(id)`, `category(id)`, `switchOrg()`. It is loaded once from `GET /bootstrap`.
- `lib/queries.ts`: `useOrgQuery(key, path)` reads `/api/o/<orgId><path>` under the query key `["org", orgId, ...key]`. Named hooks (`useTickets`, `useAssets`, `useWorkTime`, ...) wrap it.
- `useOrgApi()` gives `get`, `post`, `patch`, `put`, `del`, `upload` and `fileUrl` bound to the current farm.
- `useAct()` wraps a mutation: `await act(() => orgApi.post(...), okMessage?, form?)`. It invalidates every query of the farm, shows a toast on failure (and on success when a message is given), marks rejected form fields, and resolves to `undefined` on failure. Use it for every write instead of hand-written cache updates.
- `lib/api.ts`: `api()` adds the CSRF header and throws `ApiError(status, code, message, issues)`.

Screens that open dialogs, the ticket drawer, forms, translation and styling are described in [platform/web-app-shell.md](platform/web-app-shell.md).

## Adding a feature: checklist

1. `packages/shared`: enum values, input schema, DTO, and a capability in `permissions.ts` if the feature has its own permission.
2. `apps/api/src/db/schema.ts`: table with `orgId()`, then `npm run db:generate`.
3. `apps/api/src/routes/<area>.ts`: handlers that check the capability, validate references against the farm and filter on `req.org.id`. Register the plugin in `app.ts`.
4. `apps/api/test/`: the happy path, a permission failure and a cross-farm attempt, in the file of that area or a new one.
5. `apps/web/src/lib/queries.ts`: a query hook.
6. Page in `pages/` plus a route in `App.tsx` and navigation entries in `components/Layout.tsx` (and `pages/MorePage.tsx` for phones). Create and edit dialogs go in `features/` and are opened through `features/forms.tsx`.
7. Texts in `i18n/pl.ts` and `i18n/en.ts`.
8. `e2e/`: a browser test of the new screen's main path, on both layouts.
9. A context file in `docs/agents/` and a row in `AGENTS.md`.
