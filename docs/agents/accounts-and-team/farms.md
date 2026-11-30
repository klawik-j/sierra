# Farms (organizations)

A farm is an organization: the tenant that owns all data. In code it is `organization` / `org`; in the UI it is "farm" (`gospodarstwo`). This file covers the tenant itself, its settings, and how the web app knows which farm is current. People and roles are in [team-and-roles.md](team-and-roles.md).

## Code

Feature folder: `farms` in the shared package and the API. The web app has no `features/farms`: the current farm is part of its core, and its settings are panels of the settings screen.

| Where | Holds |
|---|---|
| `packages/shared/src/features/farms/` | `schemas.ts` (`orgInput`, `orgSettingsInput`, `orgCreateInput`), `types.ts` (`OrgDto`, `BootstrapDto`), `contract.ts` |
| `packages/shared/src/core/permissions.ts` | `OrgSettings`, `defaultOrgSettings` |
| `apps/api/src/features/farms/` | `routes.ts` (`GET /bootstrap`, `PATCH /api/o/:orgId`, `POST /api/orgs`), `create.ts` (`createOrganization()`, `ticketPrefixFor()`, default categories, `signupAllowed()`) |
| `apps/api/src/app.ts` | Resolves `/api/o/:orgId/` to `req.org` |
| `apps/api/src/core/context.ts` | `OrgContext`, `loadOrgContext()`, `requireCap()`, `allowed()` |
| `apps/web/src/core/org.tsx` | `OrgProvider`, `useOrg()` |
| `apps/web/src/features/settings/FarmPanels.tsx` | `Farm` (settings), `Farms` (switch, create) |
| `apps/web/src/app/Layout.tsx` | `OrgSwitcher` in the desktop sidebar |
| `apps/web/src/App.tsx` | `NoFarm`: signed in but member of no farm |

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

`apps/api/test/farms.test.ts` (starting more farms, farm settings) and `apps/api/test/tenancy.test.ts` (one farm never reaches another's data). Input rules: `packages/shared/test/farms-schemas.test.ts`. In the browser: farm name, ticket prefix and categories in `e2e/settings.spec.ts`, restricted ticket visibility in `e2e/team.spec.ts`.

## Not built

Farm logo, time zone, currency and units (the product spec lists them), deleting or archiving a farm, plans and billing, PostgreSQL row-level security.
