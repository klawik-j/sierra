# Sierra

Web app (PWA) for running a farm: tickets (who does what, by when, with before/after photos), working hours, vacations and sick leave per person, the machine park, buildings, fields on a map with parcels imported from Geoportal, crops, treatments (with products and doses) and yields per field and season, farm economics (purchases, costs, revenues and what each field and crop earned per season and per hectare), satellite maps of each field (vegetation and crop moisture from Sentinel-2), notes you can dictate, and contacts you can call with one tap.

Built for one family farm, structured for many: every farm is a separate organization (tenant), so it can later be offered as a service. Phone first, with dedicated desktop layouts. UI in Polish and English.

Status: **MVP**. Requirements, decisions and what is not built yet: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Run

Requires Node.js ≥ 22. No Docker needed: the database is an embedded PostgreSQL (PGlite) and files go to local disk.

```bash
npm install
cp .env.example .env
npm run db:seed         # fictional demo farm
npm run dev             # web http://localhost:5174, API :3002
```

Demo accounts (password `demo1234`):

| E-mail | Role |
|---|---|
| `demo@example.com` | Owner |
| `anna@example.com` | Admin |
| `piotr@example.com`, `marek@example.com` | Employee |

Or open `/register` to start an empty farm of your own.

To try it on a phone, open `http://<your-computer-ip>:5174` on the same Wi-Fi. Dictation and "install to home screen" need HTTPS, so they only work on `localhost` until the app is deployed.

PGlite is single-process: run `db:seed` / `db:reset` with the API stopped.

Maps, the Geoportal import and the satellite layers need internet access: the API server calls the parcel services and reads Sentinel-2 images, and the browser loads map tiles. The demo farm's fields are seeded from saved data, so they show up offline too (without the map background).

### Postgres + MinIO (optional)

```bash
npm run infra:up        # postgres:17 + minio
# .env:
# DATABASE_URL=postgres://sierra:sierra@localhost:54330/sierra
# STORAGE_DRIVER=s3
npm run dev
```

### Production build

```bash
npm run build           # apps/web/dist + apps/api/dist
npm start               # one process: the API also serves the web app on :3002
```

Migrations run on API startup. Set `NODE_ENV=production` (secure cookies) and `ALLOW_SIGNUP=false` if strangers should not be able to create farms.

## Deployment (AWS)

Same shape as Foxtrot: one small server behind CloudFront.

```mermaid
flowchart LR
    browser([Browser]) -- HTTPS --> cf[CloudFront]
    cf -- "HTTP :3001<br/>(CloudFront prefix list only)" --> ec2["EC2 t4g.nano<br/>Node.js + PostgreSQL"]
    ec2 --> ebs[("EBS gp3 data volume<br/>daily snapshots (DLM)")]
    ec2 --> s3[("S3 files bucket")]
    deploy[scripts/deploy.sh] -- release.tgz --> rel[("S3 releases bucket")]
    deploy -- SSM Run Command --> ec2
```

| Component | Choice |
|---|---|
| Region | `eu-central-1`, default VPC |
| Compute | EC2 `t4g.nano` (arm64, AL2023), 1 GiB swap, Elastic IP; process clock in `Europe/Warsaw` (work-time rules follow it) |
| Database | PostgreSQL on a separate encrypted gp3 volume (`prevent_destroy`), 7 daily DLM snapshots |
| Files | private S3 bucket, versioned, noncurrent versions expire after 30 days |
| Edge | CloudFront default certificate, `PriceClass_100`, `/assets/*` cached, everything else pass-through |
| Access | no SSH; SSM Session Manager / Run Command; IMDSv2 required |
| Secrets | the key that encrypts farms' KSeF tokens: an SSM SecureString (`/sierra/secrets-key`, random, made by Terraform), written into `/etc/sierra.env` on each deploy |
| IaC | Terraform in `infra/` (+ `infra/bootstrap/` for CI roles), state in `s3://static-sites-terraform-state-<account>/sierra/` |

```bash
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
terraform -chdir=infra init \
  -backend-config="bucket=static-sites-terraform-state-${ACCOUNT_ID}" \
  -backend-config="key=sierra/terraform.tfstate" \
  -backend-config="region=eu-central-1" \
  -backend-config="encrypt=true" \
  -backend-config="use_lockfile=true"
terraform -chdir=infra apply           # infrastructure (first boot provisioning ~15 min)
npm run deploy                         # build, upload, install via SSM
# normally both run in CI on merge to master (see CI/CD)
ALLOW_SIGNUP=false npm run deploy      # close public sign-up ("true" reopens it)
SEED_PASSWORD=... npm run deploy       # additionally create the demo farm
terraform -chdir=infra output url
```

**Sign-up.** A fresh deployment lets anyone with the address create a farm. Create yours at `/register`, then close sign-up: set the repository variable `ALLOW_SIGNUP` to `false` (applied on the next deploy) or run `ALLOW_SIGNUP=false npm run deploy`. People still join existing farms through invitation links.

**KSeF test environment.** Farms listed in `ksef_test_orgs` (`infra/production.auto.tfvars`) may connect to the ministry's KSeF TEST environment; everyone else uses production KSeF.

Shell on the instance: `aws ssm start-session --target $(terraform -chdir=infra output -raw instance_id)`.
Logs: `journalctl -u sierra`. Settings: `/etc/sierra.env`.

### CI/CD

| Workflow | Trigger | Role |
|---|---|---|
| `.github/workflows/test.yaml` | every pull request and push to `master`: typecheck, lint, generated files up to date, unit and browser tests with a coverage minimum, API tests on PostgreSQL and the S3 driver | none (no AWS access, no secrets) |
| `.github/workflows/plan.yaml` | pull request: typecheck, test, build, `terraform plan` posted as a comment | `sierra-gha-plan`: `ReadOnlyAccess` + state |
| `.github/workflows/deploy.yaml` | push to `master`, manual: typecheck, test, `terraform apply`, deploy, CloudFront invalidation | `sierra-gha-deploy`: scoped to `sierra-*` resources |

No long-lived AWS keys; roles are created by [`infra/bootstrap`](infra/bootstrap/README.md). Repository variables: `AWS_DEPLOY_ROLE_ARN`, `AWS_PLAN_ROLE_ARN`, `AWS_REGION`, `TF_STATE_BUCKET`, `ALLOW_SIGNUP`.

Running cost is the same as Foxtrot's: about $8.3 a month (EC2 `t4g.nano`, public IPv4, EBS, snapshots; CloudFront within the free tier), excluding VAT.

## Scripts

| Script | Description |
|---|---|
| `dev` | API (tsx watch) + web (Vite) |
| `build` / `start` | production build / run |
| `typecheck` | `tsc` in all workspaces |
| `lint` | ESLint (`eslint.config.js`), including the import rules between folders |
| `test` | unit tests: API (in-memory database), shared rules, web logic; parcel lookups run against recorded Geoportal answers, never the network |
| `test:e2e` | build, then browser tests against the build |
| `coverage` | unit and browser tests with line coverage and its minimum |
| `check:generated` | fails when a schema change has no migration or the icon sheet is stale |
| `db:seed` / `db:reset` | create / recreate the demo farm |
| `db:generate` | new migration after editing `apps/api/src/db/schema.ts` |
| `infra:up` / `infra:down` | docker-compose Postgres + MinIO |
| `deploy` | build and deploy to AWS (`scripts/deploy.sh`) |

## Tests

| Layer | Checks | Where | Run |
|---|---|---|---|
| Unit | the API over HTTP on an in-memory database (tenant isolation, roles, every endpoint, uploads, the seed); permission rules and validation schemas; the web app's date, hours, validation, translation and icon logic | `apps/api/test`, `packages/shared/test`, `apps/web/test` | `npm test` |
| Browser | the built app in Chromium at phone and desktop size: accounts, tickets with photos, hours and leave, machines and buildings, notes, contacts, team and invitations, settings, both languages | `e2e` | `npm run test:e2e` |
| Production parity | the API tests again on PostgreSQL and the S3 storage driver | CI | see below |

- Browser tests need Chromium: `npx playwright install chromium`. Where Playwright has no build for the system (Arch Linux, for one), use an installed browser: `E2E_CHROMIUM=/usr/bin/chromium npm run test:e2e`. They start their own server on port 3102 with a throwaway database, and every test registers a farm of its own, so local data is never touched.
- `npm run coverage` runs both layers and prints line coverage per area. It fails below the minimum in `scripts/coverage.mjs`; `npm run coverage -- --unit` leaves the browser out.
- Production parity locally: `docker compose up -d postgres`, then `TEST_DATABASE_URL=postgres://sierra:sierra@localhost:54330/sierra TEST_STORAGE=s3 npm test -w @sierra/api`. Each test file creates and drops a database of its own. `TEST_STORAGE=s3` runs the S3 driver and the AWS SDK against a stand-in for S3 inside the test process; set `S3_ENDPOINT` (and the other `S3_*` variables) to use a real bucket or S3-compatible server instead.

## Stack

| Layer | Choice |
|---|---|
| Web | React 19, Vite, Tailwind CSS 4, TanStack Query, React Router, Leaflet (maps) |
| API | Node.js, Fastify 5, TypeScript |
| Shared | zod schemas, API types, permission rules, the typed route contract (`packages/shared`) |
| DB | PostgreSQL via PGlite (embedded) or a real server; Drizzle ORM |
| Files | local disk or S3 / MinIO; `sharp` makes previews and thumbnails |
| Land data | GUGiK services ULDK and KIEG (parcels), GUGiK orthophoto and GUGiK's OpenStreetMap base map (map tiles); `@turf/union` |

```
apps/api         Fastify REST API, migrations (apps/api/drizzle), seed, tests
apps/web         React SPA / PWA, unit tests of its logic
packages/shared  enums, permissions, validation schemas, API types, unit tests
e2e              browser tests against the built app (Playwright)
docs             requirements, icon rules, feature research
docs/agents      context files for AI agents, one per feature (start at AGENTS.md)
infra            Terraform (AWS), instance bootstrap, release installer
infra/bootstrap  GitHub OIDC roles for CI (applied by hand)
.github          test (every PR and push), plan (PR) and deploy (master) workflows
scripts          deploy.sh, coverage, check of generated files, icon sheet, the lint rule for imports
```

## How it is put together

**Layout.** The three workspaces share one shape under `src/`: `core/` (what every feature builds on), `features/<name>/` (one feature, the same folder name in each workspace: `tickets`, `worktime`, `assets`, ...) and a thin layer that wires them together. A feature is imported only through its `index.ts`, and core imports no feature; `npm run lint` enforces both. Details: [docs/agents/architecture.md](docs/agents/architecture.md).

**Contract.** Each feature lists its endpoints, with their body, query and answer, in `packages/shared/src/features/<name>/contract.ts`. The API registers its handlers from those keys and the web app calls them through the same keys, so a mismatch between the two fails the typecheck.

**Tenancy.** Every farm-owned table has `org_id`. All farm data lives under `/api/o/:orgId/…`; a hook resolves the caller's active membership for that farm before any handler runs (non-members get 404), and every query filters on `org_id`. References sent by the client (assignees, machines, contacts, categories) are checked to belong to the same farm. Files are stored under `<orgId>/<fileId>/` and inherit the access rules of the ticket, asset or note they are attached to.

**Permissions.** Roles (`owner`, `admin`, `employee`) map to named capabilities in [`packages/shared/src/core/permissions.ts`](packages/shared/src/core/permissions.ts). The API enforces them; the web app uses the same functions to hide what a user cannot do. Two farm settings change what employees may do: see all tickets, and report tickets.

| | Owner | Admin | Employee |
|---|:-:|:-:|:-:|
| Farm settings | ✅ | | |
| Team, machines, buildings, fields, contacts, categories | ✅ | ✅ | view |
| Look up parcels in Geoportal, add them to a field | ✅ | ✅ | |
| Record treatments and yields, add a missing product | ✅ | ✅ | ✅ (change own only) |
| Set crops per season, keep the product list | ✅ | ✅ | |
| Economics: purchases, prices, costs, revenues, the report | ✅ | ✅ | |
| Create tickets | ✅ | ✅ | setting |
| See all tickets | ✅ | ✅ | setting (else: reported by / assigned to them) |
| Edit any ticket, assign people, delete | ✅ | ✅ | own reports; may take a ticket themselves |
| Status, checklist, photos, time on a ticket | ✅ | ✅ | when assigned or reporter |
| Comment | ✅ | ✅ | on any ticket they can see |
| Working hours | everyone's, any date | everyone's, any date | own only; current and previous month |
| Vacation, sick leave | enter for anyone; see all | enter for anyone; see all | enter own (also ahead); see everyone's vacation dates, never others' sick leave |

**Fields and Geoportal.** A field is an asset of kind `field`, so tickets, notes, photos and history work as for machines and buildings. Its land data is kept apart:

```mermaid
flowchart LR
    asset["assets (kind = field)<br/>name, type, usable area"] --- field["fields<br/>boundary, boundary source"]
    asset --- link[field_parcels] --- parcel["parcels<br/>TERYT id, boundary,<br/>registered or computed area,<br/>soil classes"]
    api[API server] -- "boundary: by id, by precinct + number, at a point" --> uldk[(ULDK)]
    api -- "registered area, class contours" --> kieg[(KIEG)]
    api --> parcel
    browser([Browser map]) -. "tiles: aerial photos, parcel and contour overlays" .-> gugik[(GUGiK)]
```

- Parcels are looked up in two free GUGiK services, called only from the API ([`apps/api/src/features/fields/geoportal.ts`](apps/api/src/features/fields/geoportal.ts)): **ULDK** for the boundary and **KIEG** for the registered area and the soil class contours. Answers are cached in memory, and a budget keeps the server inside ULDK's per-IP limits. When KIEG has no figure for a parcel or does not answer, the area is computed from the boundary and marked as computed.
- Boundaries are GeoJSON (WGS84) in JSON columns, so PGlite and PostgreSQL behave the same and no extension is needed. A field's boundary is separate from its parcels' and is, for now, their merged outline.
- The map is one component ([`apps/web/src/features/fields/LandMap.tsx`](apps/web/src/features/fields/LandMap.tsx)) that takes GeoJSON; Leaflet and the tile addresses are named only in `LandMapLeaflet.tsx`, which loads when a map is shown.

**Crops and treatments.** A season is a harvest year. `crops` say what a field grows in a season; `treatments` record what was done on it, with `treatment_products` (dose per hectare and total, in the product's unit, from the farm's own `products` list) and `treatment_machines`; `yields` what it gave. A treatment can link the ticket it came from, and a finished field ticket asks for it. Details: [docs/agents/farm-assets/crops-and-treatments.md](docs/agents/farm-assets/crops-and-treatments.md).

**Economics.** `purchases` with `purchase_lines` price the products (the latest purchase on or before the treatment day); `costs` and `revenues` belong to a field (and crop), a crop across fields, or the whole farm; the report at `/economics` gives each field and crop its revenue, costs, margin, share of farm-wide costs and result, also per hectare, and lists what is missing instead of counting it as zero. Money is whole grosze, net and gross both stored; the farm says which counts. Owners and admins only. Details: [docs/agents/farm-assets/economics.md](docs/agents/farm-assets/economics.md).

**Satellite layers.** On a field's map, vegetation (NDVI) and crop moisture (NDMI) from Sentinel-2. The API finds the images in the free Earth Search catalogue, checks each date for cloud on the field's own pixels, and reads only the window of the image under the field (about 5 MB, a few seconds, the first time); the values are kept per field and date in `satellite_images`, so each date is read once. The browser draws the grid of values, clipped to the field. Details: [docs/agents/farm-assets/satellite.md](docs/agents/farm-assets/satellite.md).

**Web app.** Server data is cached per farm (`["org", orgId, …]` query keys). A ticket opens in a drawer driven by `?t=<id>`, so it works on top of any screen and as a deep link. Create/edit dialogs live in one provider (`app/FormsProvider.tsx`). Texts are in each feature's `pl.ts` and `en.ts`, assembled in `apps/web/src/core/i18n/`; design tokens (colours, radii, light/dark) in `apps/web/src/index.css`.

## API

All under `/api`. Mutating requests need the `X-Requested-With` header (CSRF protection); the web client adds it.

| Method | Path | |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/logout` | cookie session; register also creates a farm |
| GET, PATCH | `/me` · POST `/me/password` | profile, memberships |
| POST | `/orgs` | start another farm |
| GET, POST | `/invitations/:token`, `/invitations/:token/accept` | public; the token is the secret |
| GET | `/o/:orgId/bootstrap` | farm, own role, members, categories |
| PATCH | `/o/:orgId` | farm settings |
| | `/o/:orgId/members`, `/invitations`, `/categories` | team and reference data |
| | `/o/:orgId/tickets` (+ `/:id/comments`, `/checklist`, `/time`) | tickets |
| | `/o/:orgId/assets` (+ `/:id/readings`, `/contacts/:contactId`, `/cover`) | machines, buildings and fields |
| GET | `/o/:orgId/fields`, `/fields/:id` | land data of fields: boundary, areas, soil classes; one field with its parcels |
| POST, DELETE | `/o/:orgId/fields/:id/parcels` `{ teryt }`, `/parcels/:parcelId`, `/parcels/:parcelId/refresh` | add a parcel from Geoportal, remove it, fetch its data again |
| GET | `/o/:orgId/fields/:id/satellite?season=`, `/fields/:id/satellite/:sceneId` | Sentinel-2 dates without cloud over the field; the NDVI and NDMI grids of one date |
| GET, POST, PUT, DELETE | `/o/:orgId/crops`, `/treatments`, `/yields` (`?season=&fieldId=`), `/products` | crops per field and season, treatment log, yields, the product list |
| GET, POST, PUT, DELETE | `/o/:orgId/purchases`, `/costs`, `/revenues`; GET/PUT `/economics/settings`; GET `/economics/report?season=`, `/economics/treatment-costs` | economics (owner and admin only) |
| GET | `/o/:orgId/geoportal/parcels?precinct&number`, `/geoportal/parcel?teryt`, `/geoportal/parcel-at?lon&lat` | find parcels by precinct name and number; one parcel with boundary, area and soil classes; the parcel under a point |
| | `/o/:orgId/contacts`, `/notes` (+ `/:id/convert`) | contacts, notes |
| GET | `/o/:orgId/worktime?from&to[&userId]` | daily records + time per ticket for a date range, plus who is away across the team |
| PUT, DELETE | `/o/:orgId/worktime/:userId/:date` | one person's day: hours, or `kind: vacation \| sick` |
| POST, DELETE | `/o/:orgId/absences` | vacation / sick leave over a from–to range (skips days with logged hours); cancel a range |
| POST, GET, PATCH, DELETE | `/o/:orgId/files`, `/files/:id/thumb\|preview\|original\|download` | uploads (photos, PDF; max 25 MB) |
| GET | `/o/:orgId/activity`, `/notifications` · POST `/notifications/read` | history feed, in-app notifications |
| GET | `/health` | |
