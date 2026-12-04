import { createDecipheriv } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { inflateRawSync } from "node:zlib";
import { KsefError, type ExportPackage } from "./client.js";

/*
 * An export package arrives as parts (each at most 50 MB, AES-256-CBC with PKCS#7 padding, with the export's key and
 * IV) that join into one ZIP holding `{ksefNumber}.xml` files and `_metadata.json`. The parts are decrypted as they
 * stream in and written to a temporary file; the ZIP is then read one entry at a time from that file, so memory holds
 * one invoice at a time, never the package.
 */

const MAX_ENTRY = 20 * 1024 * 1024;

/** Downloads and decrypts every part into one temporary file; call `dispose()` when done. */
export async function downloadPackage(pkg: ExportPackage, key: Buffer, iv: Buffer, maxBytes: number) {
  if (pkg.size > maxBytes) throw new KsefError("ksef_package_too_large", `The package is ${pkg.size} bytes`);
  const dir = await mkdtemp(path.join(tmpdir(), "sierra-ksef-"));
  const file = path.join(dir, "package.zip");
  const dispose = () => rm(dir, { recursive: true, force: true });
  const out = createWriteStream(file);
  // A failure is handled where it happens; a late write error after that must not crash the process.
  out.on("error", () => undefined);
  try {
    let written = 0;
    for (const part of [...pkg.parts].sort((a, b) => a.ordinalNumber - b.ordinalNumber)) {
      let res: Response;
      try {
        res = await fetch(part.url, { method: part.method ?? "GET", signal: AbortSignal.timeout(10 * 60_000) });
      } catch (err) {
        throw new KsefError("ksef_unavailable", `A package part cannot be downloaded: ${(err as Error).message}`);
      }
      if (!res.ok || !res.body) throw new KsefError("ksef_unavailable", `A package part answered ${res.status}`);
      const source = Readable.fromWeb(res.body as WebReadableStream);
      const plain = createDecipheriv("aes-256-cbc", key, iv);
      source.on("error", (err) => plain.destroy(err));
      source.pipe(plain);
      try {
        for await (const chunk of plain as AsyncIterable<Buffer>) {
          written += chunk.length;
          if (written > maxBytes) throw new KsefError("ksef_package_too_large", "The package is larger than it said");
          if (!out.write(chunk)) await once(out, "drain");
        }
      } catch (err) {
        if (err instanceof KsefError) throw err;
        throw new KsefError("ksef_failed", `A package part cannot be decrypted: ${(err as Error).message}`);
      }
    }
    out.end();
    await finished(out);
    return { file, dispose };
  } catch (err) {
    out.destroy();
    await dispose();
    throw err;
  }
}

export interface ZipFileEntry {
  name: string;
  read(): Promise<Buffer>;
}

/** The entries of a ZIP file on disk (stored or deflated), read from its central directory without loading the file. */
export async function zipFileEntries(file: string): Promise<{ entries: ZipFileEntry[]; close: () => Promise<void> }> {
  const fh = await open(file, "r");
  const read = async (pos: number, len: number) => {
    const buf = Buffer.alloc(len);
    const { bytesRead } = await fh.read(buf, 0, len, pos);
    return buf.subarray(0, bytesRead);
  };
  try {
    const { size } = await fh.stat();
    const tailLen = Math.min(size, 22 + 0xffff);
    const tail = await read(size - tailLen, tailLen);
    let eocd = -1;
    for (let p = tail.length - 22; p >= 0; p--) {
      if (tail.readUInt32LE(p) === 0x06054b50) {
        eocd = p;
        break;
      }
    }
    if (eocd < 0) throw new KsefError("ksef_failed", "The package is not a ZIP archive");
    const count = tail.readUInt16LE(eocd + 10);
    const dirSize = tail.readUInt32LE(eocd + 12);
    const dir = await read(tail.readUInt32LE(eocd + 16), dirSize);
    const entries: ZipFileEntry[] = [];
    for (let k = 0, p = 0; k < count; k++) {
      if (p + 46 > dir.length || dir.readUInt32LE(p) !== 0x02014b50) throw new KsefError("ksef_failed", "The package's ZIP directory is broken");
      const method = dir.readUInt16LE(p + 10);
      const packed = dir.readUInt32LE(p + 20);
      const unpacked = dir.readUInt32LE(p + 24);
      const nameLen = dir.readUInt16LE(p + 28);
      const local = dir.readUInt32LE(p + 42);
      const name = dir.subarray(p + 46, p + 46 + nameLen).toString("utf8");
      p += 46 + nameLen + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
      if (name.endsWith("/")) continue;
      entries.push({
        name,
        async read() {
          if (unpacked > MAX_ENTRY) throw new KsefError("ksef_failed", `${name} is too large`);
          const header = await read(local, 30);
          const start = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
          const data = await read(start, packed);
          if (method === 0) return data;
          if (method !== 8) throw new KsefError("ksef_failed", `${name}: compression ${method} is not supported`);
          return inflateRawSync(data, { maxOutputLength: MAX_ENTRY });
        },
      });
    }
    return { entries, close: () => fh.close() };
  } catch (err) {
    await fh.close();
    throw err;
  }
}
