import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { mock } from "node:test";
import type { FastifyInstance } from "fastify";
import { injectClient } from "../src/core/inject-client.js";

export { injectClient };
export type Client = ReturnType<typeof injectClient>;

/**
 * The app under test. Every test file runs in its own process with its own database:
 *   default                           throwaway in-memory PostgreSQL (PGlite), files in a temporary folder
 *   TEST_DATABASE_URL=postgres://...  a real PostgreSQL server; a database is created for the file and dropped afterwards
 *   TEST_STORAGE=s3                   the S3 storage driver; it talks to S3_ENDPOINT when that is set (a real bucket or
 *                                     S3-compatible server), otherwise to a stand-in that runs inside the test process
 * DATABASE_URL and STORAGE_DRIVER from the shell are ignored on purpose, so tests never touch real data by accident.
 */
export let app: FastifyInstance;

let filesDir: string | undefined;
let database: { adminUrl: string; name: string } | undefined;
let fakeS3: Server | undefined;

/**
 * A stand-in for S3: keeps objects in memory and answers the three requests the app makes (put, get, delete).
 * The app's storage driver and the AWS SDK run for real, over HTTP; only the service on the other end is replaced.
 */
async function startFakeS3() {
  const objects = new Map<string, { body: Buffer; type: string }>();
  fakeS3 = createServer((req, res) => {
    const key = new URL(req.url ?? "/", "http://s3").pathname;
    if (req.method === "PUT") {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        objects.set(key, { body: Buffer.concat(chunks), type: String(req.headers["content-type"] ?? "application/octet-stream") });
        res.writeHead(200, { etag: '"stand-in"' }).end();
      });
    } else if (req.method === "GET") {
      const object = objects.get(key);
      if (object) res.writeHead(200, { "content-type": object.type, "content-length": object.body.length }).end(object.body);
      else res.writeHead(404, { "content-type": "application/xml" }).end("<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>");
    } else if (req.method === "DELETE") {
      objects.delete(key);
      res.writeHead(204).end();
    } else {
      res.writeHead(405).end();
    }
  });
  await new Promise<void>((resolve) => fakeS3!.listen(0, "127.0.0.1", resolve));
  fakeS3.unref();
  return `http://127.0.0.1:${(fakeS3.address() as AddressInfo).port}`;
}

async function createDatabase(serverUrl: string) {
  const { default: postgres } = await import("postgres");
  const name = `sierra_test_${randomBytes(6).toString("hex")}`;
  const admin = postgres(serverUrl, { max: 1, onnotice: () => undefined });
  await admin.unsafe(`create database ${name}`);
  await admin.end();
  database = { adminUrl: serverUrl, name };
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

/** Sets the environment and prepares the database. Must run before anything imports `src/db/client`. */
export async function prepareEnv(env: Record<string, string> = {}) {
  const serverUrl = process.env.TEST_DATABASE_URL?.trim();
  process.env.DATABASE_URL = serverUrl ? await createDatabase(serverUrl) : "";
  process.env.PGLITE_DIR = "memory";
  if (process.env.TEST_STORAGE === "s3") {
    process.env.STORAGE_DRIVER = "s3";
    process.env.S3_BUCKET ||= "sierra-files";
    process.env.S3_REGION ||= "eu-central-1";
    process.env.S3_ENDPOINT ||= await startFakeS3();
    process.env.S3_ACCESS_KEY_ID ||= "sierra";
    process.env.S3_SECRET_ACCESS_KEY ||= "sierra-secret";
    process.env.S3_FORCE_PATH_STYLE ||= "true";
  } else {
    process.env.STORAGE_DRIVER = "fs";
    filesDir = mkdtempSync(path.join(tmpdir(), "sierra-test-"));
    process.env.FS_STORAGE_DIR = filesDir;
  }
  process.env.LOG_LEVEL = "silent";
  process.env.AUTH_RATE_LIMIT = "1000";
  delete process.env.ALLOW_SIGNUP;
  Object.assign(process.env, env);
}

/** Migrates the database chosen by `prepareEnv` and builds the app. */
export async function launchApp() {
  const { migrate } = await import("../src/db/client.js");
  const { buildApp } = await import("../src/app.js");
  await migrate();
  app = await buildApp();
  return app;
}

/** Starts the app on a fresh, migrated database. `env` overrides variables that are read at start-up. */
export async function startApp(env: Record<string, string> = {}) {
  await prepareEnv(env);
  return launchApp();
}

/** Removes what `prepareEnv` created. */
export async function cleanUp() {
  if (filesDir) rmSync(filesDir, { recursive: true, force: true });
  fakeS3?.close();
  if (database) {
    const { default: postgres } = await import("postgres");
    const admin = postgres(database.adminUrl, { max: 1, onnotice: () => undefined });
    await admin.unsafe(`drop database if exists ${database.name} with (force)`);
    await admin.end();
  }
}

export async function stopApp() {
  await app.close();
  await cleanUp();
}

export const PASSWORD = "password1";

/** Registers a person together with a new farm they own. */
export async function signUp(email: string, name: string, orgName: string) {
  const c = injectClient(app);
  await c.ok("POST", "/api/auth/register", { email, password: PASSWORD, name, orgName });
  const me = await c.ok("GET", "/api/me");
  return { c, orgId: me.memberships[0].orgId as string, userId: me.user.id as string };
}

export async function signIn(email: string, password = PASSWORD) {
  const c = injectClient(app);
  await c.ok("POST", "/api/auth/login", { email, password });
  return c;
}

/** Adds a person to a farm through its manager `c` and signs them in. */
export async function addMember(c: Client, orgId: string, email: string, name: string, role: "owner" | "admin" | "employee") {
  const { userId } = await c.ok("POST", `/api/o/${orgId}/members`, { email, name, password: PASSWORD, role });
  return { userId: userId as string, c: await signIn(email) };
}

/**
 * The people most suites need: farm A ("Alpha Farm", tickets ALP-n) with an owner, an admin and an employee,
 * and farm B ("Beta Farm") with a different owner. Call it once per file, after `startApp()`:
 * every test file runs on its own database, so each one sets up its own farms.
 */
export async function twoFarms() {
  const a = await signUp("owner-a@example.com", "Olga Owner", "Alpha Farm");
  const admin = await addMember(a.c, a.orgId, "admin-a@example.com", "Adam Admin", "admin");
  const worker = await addMember(a.c, a.orgId, "worker-a@example.com", "Wanda Worker", "employee");
  const b = await signUp("owner-b@example.com", "Bob Other", "Beta Farm");
  return { ownerA: a.c, adminA: admin.c, workerA: worker.c, ownerB: b.c, orgA: a.orgId, orgB: b.orgId, ids: { owner: a.userId, admin: admin.userId, worker: worker.userId } };
}

/**
 * Runs `fn` with the app's clock moved `days` ahead, for rules such as "a session lasts 90 days".
 * Only the JS clock moves, so keep file uploads and downloads out of `fn` (S3 rejects requests signed with a skewed clock).
 */
export async function daysLater<T>(days: number, fn: () => Promise<T>) {
  mock.timers.enable({ apis: ["Date"], now: Date.now() + days * 864e5 });
  try {
    return await fn();
  } finally {
    mock.timers.reset();
  }
}

export interface UploadFile {
  name: string;
  type: string;
  data: Buffer;
}

export function multipart(fields: Record<string, string>, file: UploadFile) {
  const boundary = "----sierra-test";
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`), file.data, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), headers: { "content-type": `multipart/form-data; boundary=${boundary}` } };
}

export async function upload(c: Client, orgId: string, fields: Record<string, string>, file: UploadFile) {
  const { payload, headers } = multipart(fields, file);
  return c.call("POST", `/api/o/${orgId}/files`, payload, headers);
}

/** A small valid PNG. */
export async function png(width = 64, height = 48) {
  const { default: sharp } = await import("sharp");
  return sharp({ create: { width, height, channels: 3, background: "#3a7d44" } }).png().toBuffer();
}

/** Local calendar day `offset` days from today, as the API understands it. */
export function day(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
