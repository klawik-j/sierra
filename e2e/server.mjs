// Starts the built app for the browser tests: throwaway in-memory database, files in a scratch folder.
// Run by Playwright (see playwright.config.ts); needs `npm run build` first.
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { startGeoportal } from "./geoportal.mjs";
import { startRegister } from "./register.mjs";
import { startSatellite } from "./satellite.mjs";
// Node runs the API tests' KSeF stand-in directly (type stripping): one stand-in for both kinds of test.
import { startKsefFake } from "../apps/api/test/ksef-fake.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const files = path.join(here, ".server", "files");
rmSync(files, { recursive: true, force: true });
mkdirSync(files, { recursive: true });

Object.assign(process.env, {
  HOST: "127.0.0.1",
  DATABASE_URL: "",
  PGLITE_DIR: "memory",
  STORAGE_DRIVER: "fs",
  FS_STORAGE_DIR: files,
  NODE_ENV: "production",
  ALLOW_SIGNUP: "true",
  // Every test registers its own farm from the same address.
  AUTH_RATE_LIMIT: "100000",
  LOG_LEVEL: process.env.LOG_LEVEL || "error",
  // Every test adds parcels from the same address.
  GEOPORTAL_RATE_LIMIT: "100000",
  ULDK_REQUESTS_PER_MINUTE: "100000",
  // Parcel lookups go to a stand-in with recorded answers, never to GUGiK.
  ...(await startGeoportal()),
  // So do satellite images, never to Earth Search or the image bucket.
  ...(await startSatellite()),
  SATELLITE_RATE_LIMIT: "100000",
  // The plant protection register is loaded from a stand-in as soon as the server is up, never from dane.gov.pl.
  ...(await startRegister()),
  // KSeF is a stand-in too: any NIP that connects finds the fixture invoices (a supplier's, its correction, a fuel station's).
  ...(await startKsefFake({ seed: true })).env,
  SECRETS_KEY: randomBytes(32).toString("base64"),
  KSEF_SYNC: "off",
  KSEF_SYNC_MIN_MINUTES: "0",
  KSEF_POLL_MS: "20",
  KSEF_RATE_LIMIT: "100000",
  KSEF_ALLOW_TEST: "true",
});

// Exit normally when Playwright stops the server, so Node writes its coverage data (NODE_V8_COVERAGE).
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));

await import("../apps/api/dist/index.js");
