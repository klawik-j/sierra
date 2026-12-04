import { constants, publicEncrypt, randomBytes, X509Certificate, type KeyObject } from "node:crypto";
import { ksefConfig } from "./config.js";

/*
 * A small client for the parts of KSeF API 2.0 the import uses (github.com/CIRFMF/ksef-api): signing in with a KSeF
 * token, exporting the farm's purchase invoices as an encrypted package, and the token's own status. Every call that
 * KSeF refuses becomes a `KsefError` with a code the web app translates.
 */

export class KsefError extends Error {
  constructor(
    readonly code: string,
    message: string,
    /** KSeF's own words, shown to the owner. */
    readonly detail: string | null = null,
  ) {
    super(message);
  }
}

/** Codes after which the token cannot be used again: the owner has to paste a new one. */
export const TOKEN_ERRORS = new Set(["ksef_token_invalid", "ksef_token_expired", "ksef_token_revoked", "ksef_token_wrong_nip", "ksef_no_permission"]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The first readable error text of a KSeF error body (exception list or problem details). */
function errorDetail(body: unknown): string | null {
  const b = body as { exception?: { exceptionDetailList?: { exceptionCode?: number; exceptionDescription?: string; details?: string[] }[] }; detail?: string; title?: string } | null;
  const first = b?.exception?.exceptionDetailList?.[0];
  if (first) return [first.exceptionCode, first.exceptionDescription, ...(first.details ?? [])].filter(Boolean).join(" ").slice(0, 500);
  return (b?.detail ?? b?.title ?? null)?.slice(0, 500) ?? null;
}

interface CallOptions {
  method?: "GET" | "POST" | "DELETE";
  bearer?: string;
  body?: unknown;
}

/** One JSON call; waits and tries again (up to three times) when KSeF says too many requests with a short Retry-After. */
export async function call<T>(base: string, path: string, opts: CallOptions = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method: opts.method ?? "GET",
        headers: {
          accept: "application/json",
          ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(opts.bearer ? { authorization: `Bearer ${opts.bearer}` } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      throw new KsefError("ksef_unavailable", `KSeF cannot be reached: ${(err as Error).message}`);
    }
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after"));
      if (attempt < 3 && Number.isFinite(wait) && wait <= 60) {
        await sleep(wait * 1000);
        continue;
      }
      throw new KsefError("ksef_rate_limited", "KSeF asks to wait before the next request", res.headers.get("retry-after"));
    }
    const text = await res.text();
    let body: unknown;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (res.ok) return body as T;
    if (res.status >= 500) throw new KsefError("ksef_unavailable", `KSeF answered ${res.status}`, errorDetail(body));
    if (res.status === 401 || res.status === 403) throw new KsefError("ksef_no_permission", `KSeF refused access (${res.status})`, errorDetail(body));
    throw new KsefError("ksef_failed", `KSeF refused ${path} (${res.status})`, errorDetail(body));
  }
}

interface PublicKeyCertificate {
  certificate: string;
  publicKeyId?: string;
  validFrom: string;
  validTo: string;
  usage: string[];
}

const keyCache = new Map<string, { at: number; certs: PublicKeyCertificate[] }>();

/** The ministry's public key for a purpose (`KsefTokenEncryption`, `SymmetricKeyEncryption`), kept for six hours. */
async function publicKey(base: string, usage: string): Promise<{ key: KeyObject; id: string | null }> {
  let cached = keyCache.get(base);
  if (!cached || Date.now() - cached.at > 6 * 3_600_000) {
    cached = { at: Date.now(), certs: await call<PublicKeyCertificate[]>(base, "/security/public-key-certificates") };
    keyCache.set(base, cached);
  }
  const now = new Date().toISOString();
  const cert = cached.certs.filter((c) => c.usage.includes(usage) && c.validFrom <= now && now <= c.validTo).sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
  if (!cert) throw new KsefError("ksef_failed", `KSeF publishes no key for ${usage}`);
  return { key: new X509Certificate(Buffer.from(cert.certificate, "base64")).publicKey, id: cert.publicKeyId ?? null };
}

const rsa = (key: KeyObject, data: Buffer) => publicEncrypt({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, data).toString("base64");

export interface Session {
  base: string;
  accessToken: string;
}

const TOKEN_DETAILS: [RegExp, string][] = [
  [/poza okresem|wygas/i, "ksef_token_expired"],
  [/uniewa/i, "ksef_token_revoked"],
  [/kontek/i, "ksef_token_wrong_nip"],
];

/** Signs in to KSeF as the farm (its NIP) with its KSeF token; throws a token error code when KSeF refuses it. */
export async function signIn(base: string, nip: string, token: string): Promise<Session> {
  const challenge = await call<{ challenge: string; timestampMs: number }>(base, "/auth/challenge", { method: "POST", body: {} });
  const { key, id } = await publicKey(base, "KsefTokenEncryption");
  const started = await call<{ referenceNumber: string; authenticationToken: { token: string } }>(base, "/auth/ksef-token", {
    method: "POST",
    body: {
      challenge: challenge.challenge,
      contextIdentifier: { type: "Nip", value: nip },
      encryptedToken: rsa(key, Buffer.from(`${token}|${challenge.timestampMs}`, "utf8")),
      ...(id ? { publicKeyId: id } : {}),
    },
  });
  const auth = started.authenticationToken.token;
  const { pollMs, authTimeoutMs } = ksefConfig();
  const until = Date.now() + authTimeoutMs;
  for (;;) {
    const status = await call<{ status: { code: number; description?: string; details?: string[] } }>(base, `/auth/rev2/${encodeURIComponent(started.referenceNumber)}`, { bearer: auth });
    const { code, description, details } = status.status;
    const words = [description, ...(details ?? [])].filter(Boolean).join(": ");
    if (code === 200) break;
    if (code === 450) throw new KsefError(TOKEN_DETAILS.find(([re]) => re.test((details ?? []).join(" ")))?.[1] ?? "ksef_token_invalid", "KSeF refused the token", words);
    if (code === 415) throw new KsefError("ksef_no_permission", "The token gives no permission in this NIP", words);
    if (code !== 100) throw new KsefError("ksef_failed", `Signing in failed (${code})`, words);
    if (Date.now() >= until) throw new KsefError("ksef_unavailable", "Signing in to KSeF takes too long");
    await sleep(pollMs);
  }
  const tokens = await call<{ accessToken: { token: string } }>(base, "/auth/token/redeem", { method: "POST", bearer: auth });
  return { base, accessToken: tokens.accessToken.token };
}

/** Ends the session; a failure is of no consequence (the access token expires by itself). */
export async function signOut(session: Session) {
  await call(session.base, "/auth/sessions/current", { method: "DELETE", bearer: session.accessToken }).catch(() => undefined);
}

/** When the token stops working, if KSeF tells a token with only invoice permissions; null when it does not. */
export async function tokenValidTo(session: Session, reference: string): Promise<Date | null> {
  try {
    const status = await call<{ validTo?: string | null }>(session.base, `/tokens/rev2/${encodeURIComponent(reference)}`, { bearer: session.accessToken });
    const date = status?.validTo ? new Date(status.validTo) : null;
    return date && !Number.isNaN(date.getTime()) ? date : null;
  } catch {
    return null;
  }
}

export interface PackagePart {
  ordinalNumber: number;
  url: string;
  method?: string;
}

export interface ExportPackage {
  invoiceCount: number;
  size: number;
  parts: PackagePart[];
  isTruncated: boolean;
  lastPermanentStorageDate?: string | null;
  permanentStorageHwmDate?: string | null;
}

export interface ExportResult {
  /** Null when there was nothing to export (the window starts after KSeF's High Water Mark). */
  package: ExportPackage | null;
  key: Buffer;
  iv: Buffer;
}

/**
 * Exports the farm's purchase invoices (it is the buyer, Podmiot2) stored in KSeF from `from` (to `to`, or as far as
 * KSeF is complete: its High Water Mark), and waits for the package. The package is encrypted with a fresh AES key
 * that only this export knows.
 */
export async function exportPurchases(session: Session, from: Date, to: Date | null): Promise<ExportResult> {
  const { key: rsaKey, id } = await publicKey(session.base, "SymmetricKeyEncryption");
  const key = randomBytes(32);
  const iv = randomBytes(16);
  const started = await call<{ referenceNumber: string }>(session.base, "/invoices/exports", {
    method: "POST",
    bearer: session.accessToken,
    body: {
      encryption: { encryptedSymmetricKey: rsa(rsaKey, key), initializationVector: iv.toString("base64"), ...(id ? { publicKeyId: id } : {}) },
      filters: {
        subjectType: "Subject2",
        dateRange: { dateType: "PermanentStorage", from: from.toISOString(), ...(to ? { to: to.toISOString() } : {}), restrictToPermanentStorageHwmDate: true },
      },
    },
  });
  const { pollMs, exportTimeoutMs } = ksefConfig();
  const until = Date.now() + exportTimeoutMs;
  for (let wait = pollMs; ; wait = Math.min(wait * 2, Math.max(pollMs, 10_000))) {
    const status = await call<{ status: { code: number; description?: string; details?: string[] }; package?: ExportPackage | null }>(session.base, `/invoices/exports/${encodeURIComponent(started.referenceNumber)}`, {
      bearer: session.accessToken,
    });
    const { code, description, details } = status.status;
    if (code === 200 && status.package) return { package: status.package, key, iv };
    // 420: the window starts after the High Water Mark, so there is nothing complete to export yet.
    if (code === 420) return { package: null, key, iv };
    if (code !== 100) throw new KsefError("ksef_failed", `The export failed (${code})`, [description, ...(details ?? [])].filter(Boolean).join(": "));
    if (Date.now() >= until) throw new KsefError("ksef_unavailable", "The export takes too long");
    await sleep(wait);
  }
}
