# Sierra: guide for AI agents

Sierra is a web app (PWA) for running a farm: tickets, working hours and leave, machines and buildings, fields with their parcels on a map (drawn, split, merged and exported too) and the agricultural parcels of the ARiMR aid application imported from eWniosekPlus, crops, treatments and yields per field and season, crop rotation across seasons with planned yields and rotation hints, the plant protection record and field cards to print and export, farm economics (costs and revenues per field, crop and season), purchase invoices imported from KSeF, stock levels of products, satellite vegetation and moisture maps of fields, notes, contacts. Every farm is a separate organization (tenant). The UI is Polish first, English second. Status: MVP.

This file is the entry point. Read it, then open the context file for the feature you are about to change (index below). All paths in these files are relative to the repository root.

## Repository

| Path | What it is |
|---|---|
| `apps/api` | Fastify 5 REST API, Drizzle ORM, migrations in `apps/api/drizzle`, seed, tests in `test/` |
| `apps/web` | React 19 SPA (Vite, Tailwind CSS 4, TanStack Query, React Router), unit tests of its logic in `test/` |
| `packages/shared` | Enums, permission rules, zod input schemas, API response types and the route contract used by both apps, unit tests in `test/` |
| `e2e` | Browser tests (Playwright) that run against the built app |
| `docs` | `REQUIREMENTS.md` (product spec, what is built and what is not), `ICONS.md`, `agents/` (these context files) |
| `infra`, `scripts`, `.github` | Terraform for AWS, deploy script, CI workflows |

## Where code lives

All three workspaces have the same shape under `src/`:

| Folder | Holds | May import |
|---|---|---|
| `core/` | What every feature builds on | Core only |
| `features/<name>/` | One feature | Core, its own files, other features through their `index.ts` |
| the rest of `src/` | Wiring: `app.ts`, `App.tsx`, `app/`, `contract.ts` | Core, and features through their `index.ts` |

A feature has the same folder name in every workspace, and its tests carry that name too, so one glob finds everything: `**/tickets/**` for the source, `**/tickets*` for the tests as well. `npm run lint` rejects an import that breaks the table. Details and the reasons: [docs/agents/architecture.md](docs/agents/architecture.md).

## Commands

```bash
npm ci                 # a fresh git worktree has no node_modules
npm run dev            # web on :5174 (proxies /api), API on :3002
npm run typecheck      # tsc in all workspaces
npm run lint           # ESLint, including which folder may import which; there is no formatter
npm test               # unit tests: API on an in-memory database, shared rules, web logic; about 10 s
npm run test:e2e       # builds, then browser tests at phone and desktop size; about 30 s, needs Chromium
npm run coverage       # both of the above with line coverage; fails below the minimum in scripts/coverage.mjs
npm run check:generated  # fails when a schema change has no migration or docs/asset-icons.svg is stale
npm run db:generate    # new migration after editing apps/api/src/db/schema.ts
npm run db:seed        # demo farm; stop the API first (the embedded database is single-process)
npm run build          # apps/web/dist and apps/api/dist
```

One test suite: `cd apps/api && npx tsx --test --test-force-exit --test-name-pattern="work time" test/worktime.test.ts`. The flags have to come before the file; `npm test -- --test-name-pattern=...` runs everything. One browser test: `npm run build`, then `npx playwright test tickets --project=phone`. Browser tests need Chromium: `npx playwright install chromium`, or `E2E_CHROMIUM=/usr/bin/chromium` to use an installed one.

Demo accounts after seeding, password `demo1234`: `demo@example.com` (owner), `anna@example.com` (admin), `piotr@example.com` and `marek@example.com` (employees).

## Rules for every change

1. **Tenant scoping.** Every farm-owned table has `org_id`, and every query filters on `req.org.id`. An id sent by the client (assignee, asset, contact, category, ticket) must be checked to belong to the same farm before it is stored. Data of another farm answers 404, never 403.
2. **Permissions are capabilities.** Ask `can(role, capability, settings)` from `packages/shared/src/core/permissions.ts` and the feature's `rules.ts` (`canViewTicket()`, `canEditWorkDay()`, ...); never compare roles. The API enforces a rule, and the web app calls the same function to hide what the user cannot do.
3. **The contract lives in `packages/shared`.** Each feature's `contract.ts` lists its endpoints with their body, query and answer. The API registers handlers from those keys (`orgRoute`, `rootRoute`) and the web app calls them through the same keys, so a path, a field or an answer that changes on one side fails `npm run typecheck` on the other. Request bodies are parsed with the zod schemas in the feature's `schemas.ts`; answers are the DTOs in its `types.ts`. A new endpoint starts with a line in its `contract.ts`.
4. **Schema changes need a migration.** Edit `apps/api/src/db/schema.ts`, run `npm run db:generate`, commit the generated SQL and snapshot. Never edit a migration that is already committed; migrations run when the API starts.
5. **No hard-coded UI text.** Add every string to both the feature's `pl.ts` (defines the keys) and `en.ts` in `apps/web/src/features/<name>/`; texts shared by all screens are in `apps/web/src/core/i18n/pl.ts` and `en.ts`. A new API error code needs an `err.<code>` key in those two.
6. **Behaviour is tested.** A change to a route or permission rule needs a test in `apps/api/test/`. Logic without a screen (`packages/shared`, the non-visual files of `apps/web/src`) has unit tests in `packages/shared/test` and `apps/web/test`. A change to what a screen does needs a browser test in `e2e/`. Each feature's context file names its test files. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:e2e`; never weaken or skip a test to make a change pass.
7. **Phone first.** Every screen must work at 360 px wide with 44 px tap targets, and has a desktop layout as well. Use the components in `apps/web/src/core/ui/` and the colour tokens in `apps/web/src/index.css`.
8. **Do not deploy.** Never run `npm run deploy`, `terraform apply` or anything in `infra/` against AWS. A merge to `master` that touches `apps/`, `packages/`, `infra/` or `scripts/` deploys to production through CI.

How requests, permissions, validation and the web data layer work, with a checklist for adding a feature: [docs/agents/architecture.md](docs/agents/architecture.md).

## Feature context files

| Category | Feature | Folder | Context file |
|---|---|---|---|
| Accounts and team | Sign-up, sign-in, sessions, profile, password | `auth` | [sign-in-and-profile.md](docs/agents/accounts-and-team/sign-in-and-profile.md) |
| | Farms: tenants, farm settings, switching farms | `farms` | [farms.md](docs/agents/accounts-and-team/farms.md) |
| | Team: members, roles, invitations | `team` | [team-and-roles.md](docs/agents/accounts-and-team/team-and-roles.md) |
| Task management | Tickets: workflow, assignment, list and board, checklist, comments, time on a ticket, categories | `tickets` | [tickets.md](docs/agents/task-management/tickets.md) |
| Workforce time | Working hours per day, team overview, payroll export | `worktime` | [work-time.md](docs/agents/workforce-time/work-time.md) |
| | Vacation and sick leave | `worktime` | [leave.md](docs/agents/workforce-time/leave.md) |
| Farm assets | Machines and buildings: registry, deadlines, meter readings, linked contacts | `assets` | [machines-and-buildings.md](docs/agents/farm-assets/machines-and-buildings.md) |
| | Fields: cadastral parcels from Geoportal, boundaries and areas, the map, soil classes | `fields` | [fields.md](docs/agents/farm-assets/fields.md) |
| | Field geometry: boundaries drawn and edited by hand, split and merge, excluded areas and the treated area, GeoJSON/KML/Shapefile export, past seasons keeping their area | `fields` | [field-geometry.md](docs/agents/farm-assets/field-geometry.md) |
| | ARiMR application import: the eWniosekPlus GML of declared agricultural parcels (działki rolne), matched to fields or made into fields, crops set, re-import, declared against Sierra's area, the parcels as the record's location | `lpis` | [arimr-import.md](docs/agents/farm-assets/arimr-import.md) |
| | Crops per field and season, treatment log (one treatment on many fields, planned treatments, copies), yields, the product list | `fieldwork`, `products` | [crops-and-treatments.md](docs/agents/farm-assets/crops-and-treatments.md) |
| | The official plant protection product register (MRiRW, from dane.gov.pl): search, linking farm products, label checks in the treatment form, EPPO codes of crops | `products`, `fieldwork` | [product-register.md](docs/agents/farm-assets/product-register.md) |
| | Crop rotation: fields × seasons grid, filling and copying seasons, the map by season, planned against harvested yield, rotation hints (breaks, GAEC 7, eco-scheme), XLSX/CSV | `rotation` | [rotation.md](docs/agents/farm-assets/rotation.md) |
| | Economics: purchases and prices, costs, revenues, the report per field and crop | `economics` | [economics.md](docs/agents/farm-assets/economics.md) |
| | Stock levels (magazyn): stock per product from purchases, done treatments and counts, value, planned use, warnings, history | `stock` | [stock.md](docs/agents/farm-assets/stock.md) |
| | KSeF purchase invoices: connecting a farm with a KSeF token (kept encrypted), the daily sync by High Water Mark, the inbox, lines matched to products (with pack sizes) or costs, corrections | `ksef` | [ksef.md](docs/agents/farm-assets/ksef.md) |
| | Records and printouts: the plant protection record (completeness check, PDF, XLSX, CSV, JSON), the field card, the treatment list export | `records` | [records.md](docs/agents/farm-assets/records.md) |
| | Satellite layers: vegetation (NDVI) and crop moisture (NDMI) from Sentinel-2 on a field's map, view only | `satellite` | [satellite.md](docs/agents/farm-assets/satellite.md) |
| Notes and contacts | Notes, dictation, note to ticket | `notes` | [notes.md](docs/agents/notes-and-contacts/notes.md) |
| | Contact directory, tap to call | `contacts` | [contacts.md](docs/agents/notes-and-contacts/contacts.md) |
| Platform | Photos and documents: upload, previews, storage | `files` | [files-and-photos.md](docs/agents/platform/files-and-photos.md) |
| | Notifications and change history | `notifications` | [notifications-and-history.md](docs/agents/platform/notifications-and-history.md) |
| | Dashboard and global search | `dashboard`, `search` (web) | [dashboard-and-search.md](docs/agents/platform/dashboard-and-search.md) |
| | Web app shell: navigation, dialogs, design system, languages, theme, PWA | `core`, `app`, `settings` (web) | [web-app-shell.md](docs/agents/platform/web-app-shell.md) |
| | Running locally, environment, CI, AWS | | [deployment.md](docs/agents/platform/deployment.md) |

## Keeping these files true

A context file describes how a feature behaves today. When a change alters an endpoint, a permission rule, a table or where code lives, update the feature's context file in the same change. When you add a feature, add a file for it under the matching category and a row to the table above. Record product decisions in `docs/REQUIREMENTS.md`, not here.
