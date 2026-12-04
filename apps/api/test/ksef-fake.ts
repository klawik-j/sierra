import { constants, createCipheriv, generateKeyPairSync, privateDecrypt, randomBytes, randomUUID, sign, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";

/*
 * A stand-in for KSeF API 2.0, for the API tests and the browser tests (e2e/server.mjs loads this file through Node's
 * type stripping, so it uses only erasable TypeScript and Node's own modules). It answers what Sierra calls, the way
 * the TEST environment answered on 4 December 2026: the public keys (a certificate made here for a key made here),
 * the challenge, sign-in with a KSeF token (RSA-OAEP), the sign-in status (100 first, then 200 or 450), tokens,
 * the token's status, and exports of purchase invoices (Subject2) as a ZIP encrypted with the export's AES key,
 * in parts. Invoices are kept per buyer NIP; `seed` fills a NIP's store with the fixtures the first time it is seen.
 *
 * A token is accepted when it reads "<ref>|nip-<NIP>|...|<secret>" for the NIP it signs in to and was not revoked or
 * expired here (`revoke`, `expire`), so a browser test can type one up.
 */

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "ksef-fixtures");
export const fixture = (name: string) => readFileSync(path.join(fixtures, name), "utf8");

// ---- A self-signed certificate for the stand-in's RSA key, in DER ----

const der = (tag: number, body: Buffer) => {
  const len = body.length;
  const head = len < 0x80 ? [len] : len < 0x100 ? [0x81, len] : [0x82, len >> 8, len & 0xff];
  return Buffer.concat([Buffer.from([tag, ...head]), body]);
};
const seq = (...parts: Buffer[]) => der(0x30, Buffer.concat(parts));
const SHA256_RSA = seq(Buffer.from("06092a864886f70d01010b", "hex"), Buffer.from("0500", "hex"));
const NAME = seq(der(0x31, seq(Buffer.from("0603550403", "hex"), der(0x0c, Buffer.from("KSeF stand-in")))));

function certificate(publicKey: KeyObject, privateKey: KeyObject) {
  const tbs = seq(
    Buffer.from("a003020102", "hex"),
    Buffer.from("020101", "hex"),
    SHA256_RSA,
    NAME,
    seq(der(0x17, Buffer.from("200101000000Z")), der(0x18, Buffer.from("21000101000000Z"))),
    NAME,
    publicKey.export({ type: "spki", format: "der" }),
  );
  return seq(tbs, SHA256_RSA, der(0x03, Buffer.concat([Buffer.from([0]), sign("sha256", tbs, privateKey)]))).toString("base64");
}

// ---- A ZIP of stored entries ----

function zip(files: { name: string; data: Buffer }[]) {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(f.data.length, 18);
    local.writeUInt32LE(f.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x800, 8);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(f.data.length, 20);
    dir.writeUInt32LE(f.data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    locals.push(local, name, f.data);
    central.push(dir, name);
    offset += 30 + name.length + f.data.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dirBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dirBytes, end]);
}

// ---- The stand-in ----

export interface FakeInvoice {
  ksefNumber: string;
  buyerNip: string;
  xml: string;
  storedAt: Date;
}

interface Template {
  file: string;
  seller: string;
  number: string;
  corrects?: string;
}

/** The fixtures a seeded NIP gets: the agricultural supplier's invoice, its correction and a fuel station's receipt invoice. */
export const SEED: Template[] = [
  { file: "fa3-vat-agro.xml", seller: "5735287530", number: "FV/2026/12/0001" },
  { file: "fa3-vat-fuel.xml", seller: "4124260808", number: "PAR/2026/12/0042" },
  { file: "fa3-kor-agro.xml", seller: "5735287530", number: "KOR/2026/12/0001", corrects: "FV/2026/12/0001" },
];

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export async function startKsefFake(options: { seed?: boolean } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const cert = certificate(publicKey, privateKey);
  const state = {
    /** Every answer is 503. */
    down: false,
    /** The next this many requests get 429 with this Retry-After (seconds). */
    tooMany: 0,
    retryAfter: 0,
    /** At most this many invoices go in one package; more make it truncated. */
    perPackage: 1000,
    /** Bytes per package part. */
    partSize: 1 << 20,
    /** The export ends with this status code instead of 200. */
    exportStatus: 200,
    /** The High Water Mark trails the clock by this much (TEST: about two minutes). */
    hwmLagMs: 0,
    /** Whether a token session may read its own token's status. */
    tokenStatusReadable: true,
    /** Parts answer this status instead of the package. */
    partStatus: 200,
    /** The package holds bytes that are not a ZIP; or is encrypted with another key. */
    garbage: false,
    wrongKey: false,
    /** Exports are refused (403). */
    forbidExport: false,
    /** Sign-in ends with this status instead of the token's verdict. */
    authResult: null as { code: number; description: string; details?: string[] } | null,
    /** Where part URLs point (a dead address makes the download fail). */
    partBase: "",
    requests: [] as string[],
    exports: [] as { from: string; to: string | null }[],
  };
  const invoices: FakeInvoice[] = [];
  const seeded = new Set<string>();
  const revoked = new Set<string>();
  const expired = new Set<string>();
  const challenges = new Map<string, number>();
  const auths = new Map<string, { nip: string; result: { code: number; description: string; details?: string[] }; polls: number; ref: string; exp: string | null }>();
  const sessions = new Map<string, { nip: string; tokenRef: string; exp: string | null }>();
  const jobs = new Map<string, { nip: string; from: Date; to: Date | null; key: Buffer; iv: Buffer; polls: number; parts: Buffer[] | null; pkg: unknown }>();
  let base = "";
  let counter = 0;

  const ksefNumber = (seller: string) => {
    counter++;
    return `${seller}-${localDay().replace(/-/g, "")}-${randomBytes(5).toString("hex").toUpperCase()}${String(counter % 100).padStart(2, "0")}-${randomBytes(1).toString("hex").toUpperCase()}`;
  };

  /** Stores an invoice for a buyer, as if a seller had just sent it; returns its KSeF number. */
  function addInvoice(buyerNip: string, xml: string, seller = "5735287530", storedAt = new Date()) {
    const number = ksefNumber(seller);
    invoices.push({ ksefNumber: number, buyerNip, xml, storedAt });
    return number;
  }

  /** Fills an invoice template for a buyer: today's dates, the numbers, the corrected invoice's KSeF number. */
  function render(t: Template, buyerNip: string, extra: Record<string, string> = {}) {
    const values: Record<string, string> = { BUYER_NIP: buyerNip, SELLER_NIP: t.seller, NUMBER: t.number, DATE: localDay(), DATETIME: new Date().toISOString().replace(/\.\d+Z$/, "Z"), CORRECTED_NUMBER: t.corrects ?? "", CORRECTED_DATE: localDay(), ...extra };
    return fixture(t.file).replace(/\{\{([A-Z_]+)\}\}/g, (_m, k: string) => values[k] ?? "");
  }

  /** The seeded fixtures for a buyer, the correction pointing at the agricultural invoice. */
  function seed(buyerNip: string, storedAt = new Date(Date.now() - 60_000)) {
    const numbers: Record<string, string> = {};
    for (const t of SEED) {
      const xml = render(t, buyerNip, t.corrects ? { CORRECTED_KSEF: numbers[t.corrects]! } : {});
      numbers[t.number] = addInvoice(buyerNip, xml, t.seller, new Date(storedAt.getTime() + Object.keys(numbers).length * 1000));
    }
    return numbers;
  }

  const hwm = () => new Date(Date.now() - state.hwmLagMs);

  function tokenProblem(token: string, nip: string): string | null {
    const parts = token.split("|");
    if (parts.length < 3 || !/^nip-\d{10}$/.test(parts[1]!)) return "Nieprawidłowe kodowanie tokenu.";
    if (parts[1] !== `nip-${nip}`) return `Token nie może być użyty w kontekście nip-${nip}.`;
    if (revoked.has(parts[0]!)) return "Token unieważniony.";
    if (expired.has(parts[0]!)) return "Token poza okresem ważności.";
    if (parts[parts.length - 1] === "wrong") return "Nieprawidłowy token.";
    return null;
  }

  const send = (res: ServerResponse, status: number, body?: unknown) => {
    res.writeHead(status, body === undefined ? {} : { "content-type": "application/json" }).end(body === undefined ? undefined : JSON.stringify(body));
  };
  const exception = (res: ServerResponse, status: number, code: number, description: string) => send(res, status, { exception: { exceptionDetailList: [{ exceptionCode: code, exceptionDescription: description, details: [] }] } });
  const bearer = (req: IncomingMessage) => (req.headers.authorization ?? "").replace(/^Bearer /, "");
  const readBody = (req: IncomingMessage) =>
    new Promise<any>((resolve) => {
      let text = "";
      req.on("data", (c: Buffer) => (text += c.toString("utf8")));
      req.on("end", () => resolve(text ? JSON.parse(text) : {}));
    });

  function buildPackage(nip: string, from: Date, to: Date | null) {
    if (options.seed && !seeded.has(nip)) {
      seeded.add(nip);
      seed(nip);
    }
    const mark = hwm();
    const until = to && to < mark ? to : mark;
    const all = invoices.filter((i) => i.buyerNip === nip && i.storedAt >= from && i.storedAt <= until).sort((a, b) => a.storedAt.getTime() - b.storedAt.getTime());
    const chosen = all.slice(0, state.perPackage);
    const truncated = all.length > chosen.length;
    const metadata = {
      invoices: chosen.map((i) => {
        const seller = /<Podmiot1>[\s\S]*?<NIP>(\d+)<\/NIP>[\s\S]*?<Nazwa>([^<]*)<\/Nazwa>/.exec(i.xml);
        return {
          ksefNumber: i.ksefNumber,
          invoiceNumber: /<P_2>([^<]*)<\/P_2>/.exec(i.xml)?.[1],
          issueDate: /<P_1>([^<]*)<\/P_1>/.exec(i.xml)?.[1],
          permanentStorageDate: i.storedAt.toISOString(),
          seller: { nip: seller?.[1], name: seller?.[2] },
          buyer: { identifier: { type: "Nip", value: nip } },
          grossAmount: Number(/<P_15>([^<]*)<\/P_15>/.exec(i.xml)?.[1] ?? 0),
          netAmount: 0,
          vatAmount: 0,
          currency: "PLN",
        };
      }),
    };
    const pkg = {
      invoiceCount: chosen.length,
      isTruncated: truncated,
      ...(truncated ? { lastPermanentStorageDate: chosen[chosen.length - 1]!.storedAt.toISOString() } : {}),
      permanentStorageHwmDate: mark.toISOString(),
      compressionType: "Zip",
    };
    const bytes = chosen.length ? zip([...chosen.map((i) => ({ name: `${i.ksefNumber}.xml`, data: Buffer.from(i.xml, "utf8") })), { name: "_metadata.json", data: Buffer.from(JSON.stringify(metadata)) }]) : null;
    return { pkg, bytes };
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://fake");
    const p = url.pathname.replace(/^\/(prod|test)/, "");
    state.requests.push(`${req.method} ${p}`);
    if (state.down) return send(res, 503, { title: "Service Unavailable" });
    if (state.tooMany > 0) {
      state.tooMany--;
      res.writeHead(429, { "retry-after": String(state.retryAfter), "content-type": "application/json" }).end("{}");
      return;
    }
    try {
      if (req.method === "GET" && p === "/v2/security/public-key-certificates") {
        const entry = (usage: string, id: string) => ({ certificate: cert, certificateId: id, publicKeyId: id, validFrom: "2020-01-01T00:00:00+00:00", validTo: "2100-01-01T00:00:00+00:00", usage: [usage] });
        return send(res, 200, [entry("KsefTokenEncryption", "token-key"), entry("SymmetricKeyEncryption", "symmetric-key")]);
      }
      if (req.method === "POST" && p === "/v2/auth/challenge") {
        const challenge = `${localDay().replace(/-/g, "")}-CR-${randomBytes(8).toString("hex").toUpperCase()}`;
        const timestampMs = Date.now();
        challenges.set(challenge, timestampMs);
        return send(res, 200, { challenge, timestamp: new Date(timestampMs).toISOString(), timestampMs, clientIp: "127.0.0.1" });
      }
      if (req.method === "POST" && p === "/v2/auth/ksef-token") {
        const body = await readBody(req);
        const at = challenges.get(body.challenge);
        if (at === undefined) return exception(res, 400, 21111, "Nieprawidłowe wyzwanie autoryzacyjne.");
        challenges.delete(body.challenge);
        const plain = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(body.encryptedToken, "base64")).toString("utf8");
        const cut = plain.lastIndexOf("|");
        const token = plain.slice(0, cut);
        const nip = body.contextIdentifier?.value as string;
        const problem = Number(plain.slice(cut + 1)) !== at ? "Nieprawidłowy czas tokena." : tokenProblem(token, nip);
        const ref = `${localDay().replace(/-/g, "")}-AU-${randomBytes(6).toString("hex").toUpperCase()}`;
        const auth = randomUUID();
        auths.set(auth, {
          nip,
          ref: token.split("|")[0]!,
          exp: /\|exp-(\d{4})(\d{2})(\d{2})\|/.exec(token)?.slice(1).join("-") ?? null,
          polls: 0,
          result: problem ? { code: 450, description: "Uwierzytelnianie zakończone niepowodzeniem z powodu błędnego tokenu", details: [problem] } : { code: 200, description: "Uwierzytelnianie zakończone sukcesem" },
        });
        return send(res, 202, { referenceNumber: ref, authenticationToken: { token: auth, validUntil: new Date(Date.now() + 45 * 60_000).toISOString() } });
      }
      const authStatus = /^\/v2\/auth\/rev2\/([^/]+)$/.exec(p);
      if (req.method === "GET" && authStatus) {
        const a = auths.get(bearer(req));
        if (!a) return send(res, 401, { title: "Unauthorized", status: 401 });
        a.polls++;
        if (a.polls > 1 && state.authResult) a.result = state.authResult;
        return send(res, 200, { status: a.polls === 1 ? { code: 100, description: "Uwierzytelnianie w toku" } : a.result });
      }
      if (req.method === "POST" && p === "/v2/auth/token/redeem") {
        const a = auths.get(bearer(req));
        if (!a || a.result.code !== 200) return exception(res, 400, 21301, "Brak autoryzacji.");
        auths.delete(bearer(req));
        const access = randomUUID();
        sessions.set(access, { nip: a.nip, tokenRef: a.ref, exp: a.exp });
        return send(res, 200, { accessToken: { token: access, validUntil: new Date(Date.now() + 15 * 60_000).toISOString() }, refreshToken: { token: randomUUID(), validUntil: new Date(Date.now() + 7 * 864e5).toISOString() } });
      }
      const session = sessions.get(bearer(req));
      if (req.method === "DELETE" && p === "/v2/auth/sessions/current") {
        if (!session) return send(res, 401, { title: "Unauthorized", status: 401 });
        return send(res, 204);
      }
      const tokenStatus = /^\/v2\/tokens\/rev2\/([^/]+)$/.exec(p);
      if (req.method === "GET" && tokenStatus) {
        if (!session) return send(res, 401, { title: "Unauthorized", status: 401 });
        if (!state.tokenStatusReadable || decodeURIComponent(tokenStatus[1]!) !== session.tokenRef) return send(res, 403, { title: "Forbidden", status: 403 });
        return send(res, 200, { referenceNumber: session.tokenRef, validTo: session.exp ? `${session.exp}T12:00:00+00:00` : new Date(Date.now() + 90 * 864e5).toISOString(), status: { code: "Active" } });
      }
      if (req.method === "POST" && p === "/v2/invoices/exports") {
        if (!session) return send(res, 401, { title: "Unauthorized", status: 401 });
        if (state.forbidExport) return send(res, 403, { title: "Forbidden", status: 403, detail: "Brak uprawnień." });
        const body = await readBody(req);
        if (body.filters?.subjectType !== "Subject2" || body.filters?.dateRange?.dateType !== "PermanentStorage") return exception(res, 400, 21405, "Błąd walidacji danych wejściowych.");
        const key = privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(body.encryption.encryptedSymmetricKey, "base64"));
        const ref = `${localDay().replace(/-/g, "")}-EH-${randomBytes(6).toString("hex").toUpperCase()}`;
        const range = body.filters.dateRange;
        state.exports.push({ from: range.from, to: range.to ?? null });
        jobs.set(ref, { nip: session.nip, from: new Date(range.from), to: range.to ? new Date(range.to) : null, key, iv: Buffer.from(body.encryption.initializationVector, "base64"), polls: 0, parts: null, pkg: null });
        return send(res, 201, { referenceNumber: ref });
      }
      const exportStatus = /^\/v2\/invoices\/exports\/([^/]+)$/.exec(p);
      if (req.method === "GET" && exportStatus) {
        const job = jobs.get(decodeURIComponent(exportStatus[1]!));
        if (!session || !job || job.nip !== session.nip) return exception(res, 400, 21405, "Nie znaleziono eksportu.");
        job.polls++;
        if (job.polls === 1) return send(res, 200, { status: { code: 100, description: "Eksport faktur w toku" } });
        if (state.exportStatus !== 200) return send(res, 200, { status: { code: state.exportStatus, description: "Eksport nie powiódł się", details: ["stand-in"] } });
        if (job.from > hwm()) return send(res, 200, { status: { code: 420, description: "Zakres filtrowania wykracza poza dostępny zakres danych" } });
        if (!job.pkg) {
          const built = buildPackage(job.nip, job.from, job.to);
          const pkg = built.pkg;
          const bytes = built.bytes && state.garbage ? randomBytes(built.bytes.length) : built.bytes;
          const parts: Buffer[] = [];
          for (let i = 0; bytes && i < bytes.length; i += state.partSize) {
            const c = createCipheriv("aes-256-cbc", state.wrongKey ? randomBytes(32) : job.key, job.iv);
            parts.push(Buffer.concat([c.update(bytes.subarray(i, i + state.partSize)), c.final()]));
          }
          job.parts = parts;
          const ref = decodeURIComponent(exportStatus[1]!);
          job.pkg = { ...pkg, size: bytes?.length ?? 0, parts: parts.map((part, n) => ({ ordinalNumber: n + 1, partName: `${ref}-${String(n + 1).padStart(3, "0")}.zip.aes`, method: "GET", url: `${state.partBase || base}/storage/${ref}/${n + 1}`, encryptedPartSize: part.length })) };
        }
        return send(res, 200, { status: { code: 200, description: "Eksport faktur zakończony sukcesem" }, package: job.pkg });
      }
      const part = /^\/storage\/([^/]+)\/(\d+)$/.exec(p);
      if (req.method === "GET" && part) {
        const bytes = jobs.get(part[1]!)?.parts?.[Number(part[2]) - 1];
        if (!bytes || state.partStatus !== 200) return send(res, bytes ? state.partStatus : 404);
        res.writeHead(200, { "content-type": "application/octet-stream" }).end(bytes);
        return;
      }
      send(res, 404, { title: "Not Found" });
    } catch (err) {
      send(res, 500, { title: (err as Error).message });
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    /** For the API: production at /prod/v2, the test environment at /test/v2 (the same stand-in). */
    url: `${base}/prod/v2`,
    testUrl: `${base}/test/v2`,
    env: { KSEF_URL: `${base}/prod/v2`, KSEF_TEST_URL: `${base}/test/v2` },
    state,
    invoices,
    addInvoice,
    render,
    seed,
    /** A token for a NIP, as the ministry's app shows one, valid for a year. */
    token: (nip: string, secret = randomBytes(32).toString("hex")) => `${localDay().replace(/-/g, "")}-EC-${randomBytes(6).toString("hex").toUpperCase()}|nip-${nip}|exp-${localDay(new Date(Date.now() + 365 * 864e5)).replace(/-/g, "")}|${secret}`,
    revoke: (token: string) => revoked.add(token.split("|")[0]!),
    expire: (token: string) => expired.add(token.split("|")[0]!),
    close: () => server.close(),
  };
}
