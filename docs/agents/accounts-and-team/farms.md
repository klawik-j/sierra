# Farms (organizations)

A farm is an organization: the tenant that owns all data. In code it is `organization` / `org`; in the UI it is "farm" (`gospodarstwo`). This file covers the tenant itself, its settings, and how the web app knows which farm is current. People and roles are in [team-and-roles.md](team-and-roles.md).

## Code

| Layer | File | Holds |
|---|---|---|
| API | `apps/api/src/app.ts` | Resolves `/api/o/:orgId/` to `req.org` |
| API | `apps/api/src/core/context.ts` | `OrgContext`, `loadOrgContext()`, `requireCap()`, `allowed()` |
| API | `apps/api/src/routes/orgs.ts` | `GET /bootstrap`, `PATCH /o/:orgId` |
| API | `apps/api/src/features/auth/routes.ts` | `POST /api/orgs` |
| API | `apps/api/src/features/farms/create.ts` | `createOrganization()`, `ticketPrefixFor()`, default categories |
| Shared | `packages/shared/src/permissions.ts` | `OrgSettings`, `defaultOrgSettings` |
| Shared | `packages/shared/src/schemas.ts` | `orgInput`, `orgSettingsInput`, `orgCreateInput` |
| Web | `apps/web/src/core/org.tsx` | `OrgProvider`, `useOrg()` |
| Web | `apps/web/src/features/settings/SettingsPage.tsx` | `Farm` panel (settings), `Farms` panel (switch, create) |
| Web | `apps/web/src/app/Layout.tsx` | `OrgSwitcher` in the desktop sidebar |
| Web | `apps/web/src/App.tsx` | `NoFarm`: signed in but member of no farm |

## Data

`organizations`: `name`, `ticketPrefix` (2 to 5 letters, default from the name, fallback `SRA`), `ticketSeq` (last ticket number), `address`, `phone`, `settings` (JSON, `OrgSettings`).

`OrgSettings` has two switches, both `true` by default:

- `employeesSeeAllTickets`: employees see every ticket, or only those they reported or are assigned to.
- `employeesCreateTickets`: employees may report tickets.

Stored settings are merged over `defaultOrgSettings` on read, so a new switch needs a default there and no data migration.

## API

| Method and path | Permission | Notes |
|---|---|---|
| `GET /api/o/:orgId/bootstrap` | member | `BootstrapDto`: farm, caller's role, all members (also inactive), categories |
| `PATCH /api/o/:orgId` | `org.manage` (owner) | `orgInput`, partial. `settings` is replaced as a whole object |
| `POST /api/orgs` | signed in | Starts another farm with the caller as owner; 403 `signup_disabled` when sign-up is closed |

## Rules

- Tenant resolution happens once, in the `preHandler` hook. A user without an active membership of `:orgId` gets 404, the same answer as for a farm that does not exist.
- Creating a farm (`createOrganization`) also creates the owner membership and six default ticket categories in the creator's language.
- The ticket key (`GZD-12`) is built from the current `ticketPrefix` when a ticket is read. Changing the prefix renames every ticket of the farm.
- There is no endpoint to delete a farm. Deleting the row cascades to all its data (used by `db:reset`).

## Web

- `OrgProvider` picks the farm: the id in `localStorage` key `sierra.org` if the user is still a member, otherwise the first membership. `switchOrg(id)` stores the id and re-renders.
- All server data is cached under `["org", orgId, ...]`, so switching farms cannot mix data. `["me"]` and `["org", orgId, "bootstrap"]` are the two queries the shell needs before rendering.
- `useOrg().can(capability)` already takes the farm settings into account.
- With more than one membership the sidebar shows a farm selector; Settings lists the farms and has "start another farm".
- A user with no membership sees `NoFarm`, which can create one.

## Tests

Suites `tenant isolation` and `roles` ("farm settings can stop employees from reporting tickets") in `apps/api/test/api.test.ts`; `more farms` in `apps/api/test/auth.test.ts`. In the browser: farm name, ticket prefix and categories in `e2e/settings.spec.ts`, restricted ticket visibility in `e2e/team.spec.ts`.

## Not built

Farm logo, time zone, currency and units (the product spec lists them), deleting or archiving a farm, plans and billing, PostgreSQL row-level security.
