# Running, environment, CI and deployment

How the app runs locally and in production, and what an agent may and may not touch. The full operator's guide (Terraform commands, costs, AWS diagram) is in `README.md`; this file is the short version for making code changes safely.

## Code

| Path | Holds |
|---|---|
| `package.json` | Workspace scripts |
| `.env.example` | Every environment variable with its default |
| `apps/api/src/db/client.ts` | Chooses PGlite or PostgreSQL; exports `db`, `migrate` |
| `apps/api/src/index.ts` | Runs migrations, then starts the server |
| `apps/api/src/db/seed.ts` | Demo farm, created through the real API. Its dates and weekdays come from the process's local calendar (`dateAt()`), the one the API checks days against |
| `apps/api/build.mjs` | esbuild bundle of the API (workspace packages inlined, npm packages external) |
| `apps/web/vite.config.ts` | Dev server on 5174, `/api` proxied to the API |
| `docker-compose.yml` | Optional PostgreSQL 17 and MinIO for local use |
| `infra/` | Terraform: EC2, EBS, S3, CloudFront, IAM, the SSM SecureString `/sierra/secrets-key` (`secrets.tf`); `user-data.sh.tftpl` (first boot), `install-release.sh` (each release: also writes `SECRETS_KEY` from SSM and `KSEF_TEST_ORGS` into `/etc/sierra.env`); `production.auto.tfvars` (non-secret production settings: `ksef_test_orgs`) |
| `infra/bootstrap/` | IAM roles for GitHub Actions, applied by hand (the deploy role may manage SSM parameters under `/sierra/*`) |
| `scripts/deploy.sh` | Build, upload to S3, install on the instance through SSM |
| `.github/workflows/test.yaml`, `.github/workflows/plan.yaml`, `.github/workflows/deploy.yaml` | CI |
| `playwright.config.ts`, `e2e/server.mjs` | Browser tests: start the built app on port 3102 with a throwaway database, and stand-ins for the Geoportal parcel services (`e2e/geoportal.mjs`), for the satellite image catalogue and bucket (`e2e/satellite.mjs`), for dane.gov.pl's plant protection register (`e2e/register.mjs`) and for KSeF (`apps/api/test/ksef-fake.ts`, the API tests' stand-in, run through Node's type stripping) |
| `scripts/coverage.mjs`, `scripts/check-generated.sh` | Coverage with its minimum; check that migrations and the icon sheet are up to date |

## Local

- Node.js 22 or newer; CI and production use 24. `npm ci` at the repository root installs all workspaces.
- Default setup needs no Docker: the database is PGlite stored in `./.data/pg`, files go to `./.data/files` (paths relative to `apps/api`, where the scripts run). `.data/` is ignored by git.
- PGlite allows one process at a time. Stop `npm run dev` before `npm run db:seed`, `db:reset` or `db:migrate`.
- `npm run dev` starts the API with `tsx watch` and the web app with Vite. Open `http://localhost:5174`. The scripts read `.env` from the repository root if it exists.
- `npm run build && npm start` runs the production shape: one process on port 3002 serving both the API and the built web app.
- Tests set their own environment (in-memory database, temporary file directory) and ignore `.env`, `DATABASE_URL` and `STORAGE_DRIVER`. To run the API tests the way production runs: `docker compose up -d postgres`, then `TEST_DATABASE_URL=postgres://sierra:sierra@localhost:54330/sierra TEST_STORAGE=s3 npm test -w @sierra/api`; each test file creates and drops a database of its own. `TEST_STORAGE=s3` uses the S3 driver against a stand-in for S3 inside the test process, or against `S3_ENDPOINT` when that is set.
- Browser tests need Chromium: `npx playwright install chromium`, or `E2E_CHROMIUM=<path>` to use an installed one.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT`, `HOST` | `3002`, `0.0.0.0` | API listener |
| `DATABASE_URL` | empty | Set: real PostgreSQL. Empty: PGlite |
| `PGLITE_DIR` | `./.data/pg` | PGlite directory; `memory` for a throwaway database |
| `DB_POOL_MAX` | `10` | PostgreSQL pool size |
| `STORAGE_DRIVER` | `fs` | `fs` or `s3`; the `S3_*` and `FS_STORAGE_DIR` variables configure them |
| `ALLOW_SIGNUP` | `true` | `false` closes public sign-up and creating more farms |
| `AUTH_RATE_LIMIT` | `20` | Attempts per minute on auth endpoints |
| `ULDK_URL`, `KIEG_URL` | GUGiK's public services | Where parcels are looked up (see [fields.md](../farm-assets/fields.md)); the server needs outbound internet for them |
| `GEOPORTAL_RATE_LIMIT` | `60` | Parcel lookups per client and minute |
| `STAC_URL` | `https://earth-search.aws.element84.com/v1` | Sentinel-2 catalogue (see [satellite.md](../farm-assets/satellite.md)); the server reads the images from AWS's public bucket |
| `SATELLITE_RATE_LIMIT` | `120` | Satellite requests per client and minute (the dates list is polled while dates are checked) |
| `SATELLITE_CHECK_BUDGET_MS` | `5000` | How long one dates request spends checking dates for cloud before answering with the rest pending |
| `SOR_API_URL`, `SOR_SYNC`, `SOR_SYNC_DELAY_MS`, `SOR_SYNC_HOURS` | dane.gov.pl's API, on, `30000`, `6` | Where and how often the plant protection register is checked for a new month (see [product-register.md](../farm-assets/product-register.md)); `SOR_SYNC=off` turns it off. Started by `src/index.ts` only, so tests and the seed never download it |
| `SECRETS_KEY`, `SECRETS_KEY_PREVIOUS` | made up outside production | 32-byte key (base64 or hex) that encrypts farms' secrets (KSeF tokens) in the database; the previous one while rotating. Production reads it from SSM; without it there, KSeF cannot be connected. Locally a key is made in `.data/secrets.key` (or memory) |
| `KSEF_URL`, `KSEF_TEST_URL` | the ministry's production and TEST API 2.0 | Where KSeF is (see [ksef.md](../farm-assets/ksef.md)) |
| `KSEF_TEST_ORGS`, `KSEF_ALLOW_TEST` | empty, off | Farms (ids) that may connect to KSeF TEST; `true`: every farm. Production: the Terraform variable `ksef_test_orgs` |
| `KSEF_SYNC`, `KSEF_SYNC_HOURS`, `KSEF_SYNC_DELAY_MS`, `KSEF_SYNC_MIN_MINUTES` | on, `24`, `120000`, `15` | The daily download (`off` turns it off; started by `src/index.ts` only); the least time between two syncs of a farm |
| `KSEF_POLL_MS`, `KSEF_AUTH_TIMEOUT_MS`, `KSEF_EXPORT_TIMEOUT_MS`, `KSEF_MAX_EXPORTS`, `KSEF_MAX_PACKAGE_MB`, `KSEF_RATE_LIMIT` | `1000`, `60000`, `600000`, `12`, `200`, `10` | Polling of KSeF operations, exports per sync, the largest package, connect attempts per client and minute |
| `ULDK_REQUESTS_PER_MINUTE` | | Only after GUGiK has whitelisted the server's IP: our own ULDK ceiling instead of the public limits |
| `NODE_ENV` | | `production` turns on `Secure` cookies |
| `LOG_LEVEL` | `info` | Fastify logger |
| `SEED_PASSWORD` | `demo1234` | Password of the demo accounts |
| `TZ` | | Production sets `Europe/Warsaw`; the working-hours rules use the process's local date |

`PUBLIC_URL` appears in `.env.example` but nothing reads it; invitation links are built in the browser from `window.location.origin`.

## Migrations

`npm run db:generate` (drizzle-kit) compares `apps/api/src/db/schema.ts` with the latest snapshot and writes a new SQL file and snapshot into `apps/api/drizzle/`. Commit both, plus `meta/_journal.json`. Migrations are applied automatically when the API starts and at the start of tests and seeding, so a broken migration stops production from starting. Never edit or delete a committed migration; add a new one. Write migrations that work on existing data (a new `NOT NULL` column needs a default).

## CI

| Workflow | Runs on | Does |
|---|---|---|
| `test.yaml` | Every pull request and every push to `master` | Typecheck, `npm run lint`, `npm run check:generated`, `npm run coverage` (unit tests, build, browser tests in Chromium, coverage minimum); a second job runs the API tests on PostgreSQL (from `docker-compose.yml`) with the S3 storage driver. Needs no secrets |
| `plan.yaml` | Pull requests that touch `apps/`, `packages/`, `infra/`, `scripts/`, `package.json` or `package-lock.json` | `npm ci`, typecheck, test, build; `terraform plan` posted as a comment |
| `deploy.yaml` | Push to `master` touching the same paths, or manual | Typecheck, test, `terraform apply`, `scripts/deploy.sh`, CloudFront invalidation |

Changes limited to `docs/`, `README.md` or `AGENTS.md` trigger neither `plan.yaml` nor `deploy.yaml`. Before opening a pull request run what CI runs: `npm run typecheck && npm run lint && npm run check:generated && npm run coverage`.

## Production

One EC2 instance (arm64) behind CloudFront runs the API as a systemd service `sierra` with PostgreSQL on a separate volume; files are in a private S3 bucket. The same Node process serves the web app. Settings live in `/etc/sierra.env` on the instance.

Consequences for code:

- The server is small (`t4g.nano`). Avoid work that holds a lot of memory or CPU per request; image processing is deliberately kept lean (`sharp.concurrency(1)`, no cache). Satellite images are read at most one at a time (plus three small cloud checks), about +15 to +55 MB while it runs.
- The app sits behind a proxy (`trustProxy: true`); client IPs for rate limiting come from the forwarded header.
- Only `/assets/*` (hashed build output) is cached by the CDN; API responses are not.
- A native npm dependency must have an arm64 Linux build.

## What an agent must not do

- Run `npm run deploy`, `scripts/deploy.sh`, `terraform apply` or `terraform destroy`, or any AWS command that changes state.
- Change `infra/bootstrap/` (IAM roles for CI) or the workflows' permissions without being asked. (Phase B4 was asked to: the SSM statement, applied by hand following its README.)
- Commit `.env`, `.data/` or credentials.
- Merge to `master`: that deploys.
