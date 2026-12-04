import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

/*
 * Secrets a farm gives Sierra (its KSeF token) are kept encrypted: AES-256-GCM with a fresh 96-bit nonce per record,
 * bound to what the secret belongs to (the additional data, e.g. the farm's id, so a value copied to another row does not
 * open), with the id of the key that sealed it, so the key can be rotated.
 *
 * The key is `SECRETS_KEY` (32 bytes, base64 or hex). In production it comes from AWS SSM Parameter Store (a SecureString
 * made by Terraform, written into /etc/sierra.env when a release is installed); after a rotation the old one goes in
 * `SECRETS_KEY_PREVIOUS` until every record is sealed again. Without a key in production nothing can be stored
 * (`secretsReady()` is false). Outside production a missing key is made up: kept in `.data/secrets.key` next to the
 * local database, or only in memory for a throwaway database.
 */

export class SecretsError extends Error {}

export interface Sealed {
  cipher: string;
  nonce: string;
  keyId: string;
}

interface Key {
  id: string;
  bytes: Buffer;
}

function parseKey(raw: string | undefined): Key | null {
  const text = raw?.trim();
  if (!text) return null;
  const bytes = /^[0-9a-f]{64}$/i.test(text) ? Buffer.from(text, "hex") : Buffer.from(text, "base64");
  if (bytes.length !== 32) throw new SecretsError("SECRETS_KEY must be 32 bytes, base64 or hex");
  // The id names the key without revealing it: the first 8 bytes of its SHA-256.
  return { id: createHash("sha256").update(bytes).digest("hex").slice(0, 16), bytes };
}

function devKey(): Key {
  const dir = process.env.PGLITE_DIR || "./.data/pg";
  if (dir === "memory") return parseKey(randomBytes(32).toString("base64"))!;
  const file = path.join(path.dirname(dir), "secrets.key");
  if (!existsSync(file)) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(32).toString("base64"), { mode: 0o600 });
  }
  return parseKey(readFileSync(file, "utf8"))!;
}

let made: Key | undefined;

/** The keys, read from the environment on every use (so a test can rotate them); a made-up one is made once. */
function loadKeys() {
  let current = parseKey(process.env.SECRETS_KEY);
  if (!current && process.env.NODE_ENV !== "production") current = made ??= devKey();
  const previous = parseKey(process.env.SECRETS_KEY_PREVIOUS);
  return { current, all: [current, previous].filter((k): k is Key => !!k) };
}

/** Whether secrets can be sealed: a valid key is configured (or made up outside production). */
export function secretsReady() {
  try {
    return !!loadKeys().current;
  } catch {
    return false;
  }
}

export function seal(plain: string, boundTo: string): Sealed {
  const key = loadKeys().current;
  if (!key) throw new SecretsError("No SECRETS_KEY configured");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key.bytes, nonce);
  cipher.setAAD(Buffer.from(boundTo, "utf8"));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return { cipher: body.toString("base64"), nonce: nonce.toString("base64"), keyId: key.id };
}

/** Opens a sealed secret; throws `SecretsError` when its key is gone or it was changed or moved. */
export function unseal(sealed: Sealed, boundTo: string): string {
  const key = loadKeys().all.find((k) => k.id === sealed.keyId);
  if (!key) throw new SecretsError("The key that sealed this secret is not configured");
  const body = Buffer.from(sealed.cipher, "base64");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key.bytes, Buffer.from(sealed.nonce, "base64"));
    decipher.setAAD(Buffer.from(boundTo, "utf8"));
    decipher.setAuthTag(body.subarray(body.length - 16));
    return Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretsError("The secret cannot be opened");
  }
}

/** Whether a secret should be sealed again with the current key (it was sealed with a previous one). */
export const needsReseal = (sealed: Pick<Sealed, "keyId">) => sealed.keyId !== loadKeys().current?.id;
