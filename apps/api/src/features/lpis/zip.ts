import { inflateRawSync } from "node:zlib";

/*
 * Reads the one file wanted out of a ZIP archive in memory: stored or deflated entries, from the central directory.
 * Sizes are checked before anything is inflated and inflating stops at the limit, so a small archive cannot expand
 * into gigabytes.
 */

export class ZipError extends Error {}

export interface ZipEntry {
  name: string;
  size: number;
  read(): Buffer;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export function zipEntries(buf: Buffer, maxEntrySize: number): ZipEntry[] {
  // The end of central directory record sits in the last 22 bytes plus a comment of up to 64 kB.
  let eocd = -1;
  for (let p = buf.length - 22; p >= Math.max(0, buf.length - 22 - 0xffff); p--) {
    if (buf.readUInt32LE(p) === EOCD) {
      eocd = p;
      break;
    }
  }
  if (eocd < 0) throw new ZipError("Not a ZIP archive");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL) throw new ZipError("Broken central directory");
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const packed = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    // Bit 11: the name is UTF-8; otherwise it is CP437, which only matters for letters we never look at.
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString(flags & 0x800 ? "utf8" : "latin1");
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    entries.push({
      name,
      size,
      read() {
        if (flags & 0x1) throw new ZipError("The archive is encrypted");
        if (size > maxEntrySize) throw new ZipError("The file in the archive is too large");
        if (local + 30 > buf.length || buf.readUInt32LE(local) !== LOCAL) throw new ZipError("Broken local header");
        const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
        const data = buf.subarray(start, start + packed);
        if (method === 0) return Buffer.from(data);
        if (method !== 8) throw new ZipError(`Compression method ${method} is not supported`);
        try {
          return inflateRawSync(data, { maxOutputLength: maxEntrySize });
        } catch {
          throw new ZipError("The file in the archive cannot be unpacked");
        }
      },
    });
  }
  return entries;
}
