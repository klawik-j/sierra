import { Readable } from "node:stream";
import { createInflateRaw, inflateRawSync } from "node:zlib";

/**
 * Just enough of XLSX to read the register's monthly files: the zip's central directory, the shared strings, and the
 * rows of the first sheet, streamed. The sheet is inflated and parsed a chunk at a time, so a 5 MB sheet never sits in
 * memory as one string; only the shared strings (what the cells point at) are kept whole.
 */

interface ZipEntry {
  method: number;
  compressedSize: number;
  localOffset: number;
}

function zipEntries(zip: Buffer) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip file");
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  const entries = new Map<string, ZipEntry>();
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error("Broken zip directory");
    const nameLength = zip.readUInt16LE(p + 28);
    const extra = zip.readUInt16LE(p + 30);
    const comment = zip.readUInt16LE(p + 32);
    const name = zip.toString("utf8", p + 46, p + 46 + nameLength);
    entries.set(name, { method: zip.readUInt16LE(p + 10), compressedSize: zip.readUInt32LE(p + 20), localOffset: zip.readUInt32LE(p + 42) });
    p += 46 + nameLength + extra + comment;
  }
  return entries;
}

function entryData(zip: Buffer, entry: ZipEntry) {
  const p = entry.localOffset;
  if (zip.readUInt32LE(p) !== 0x04034b50) throw new Error("Broken zip entry");
  const start = p + 30 + zip.readUInt16LE(p + 26) + zip.readUInt16LE(p + 28);
  const data = zip.subarray(start, start + entry.compressedSize);
  if (entry.method !== 0 && entry.method !== 8) throw new Error(`Unsupported zip compression ${entry.method}`);
  return { data, deflated: entry.method === 8 };
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** XML text to a string: entities, and OOXML's `_x000D_` escapes of control characters. */
export function xmlText(s: string) {
  return s
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => (e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : entities[e.toLowerCase()]!))
    .replace(/_x000D_(\r?\n)?/gi, "\n")
    .replace(/_x([0-9a-f]{4})_/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\r\n?/g, "\n");
}

/** The text of every `<t>` inside an element (a shared string or an inline string may be split into runs). */
const runs = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => xmlText(m[1]!)).join("");

function sharedStrings(zip: Buffer, entries: Map<string, ZipEntry>) {
  const entry = entries.get("xl/sharedStrings.xml");
  if (!entry) return [];
  const { data, deflated } = entryData(zip, entry);
  const xml = (deflated ? inflateRawSync(data) : data).toString("utf8");
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => (m[1] ? runs(m[1]) : ""));
}

export type Cell = string | number | null;

const columnIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) break;
    n = n * 26 + code - 64;
  }
  return n - 1;
};

function parseRow(xml: string, strings: string[]): Cell[] {
  const row: Cell[] = [];
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = m[1]!;
    const body = m[2] ?? "";
    const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
    const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
    const col = ref ? columnIndex(ref) : row.length;
    const v = /<v>([^<]*)<\/v>/.exec(body)?.[1];
    let value: Cell = null;
    if (type === "s") value = v === undefined ? null : (strings[Number(v)] ?? null);
    else if (type === "inlineStr") value = runs(body);
    else if (type === "str" || type === "e") value = v === undefined ? null : xmlText(v);
    else if (type === "b") value = v === undefined ? null : Number(v);
    else if (v !== undefined) value = Number(v);
    while (row.length < col) row.push(null);
    row[col] = value === "" ? null : value;
  }
  return row;
}

/** The rows of the workbook's first sheet, the header row included, one at a time. */
export async function* xlsxRows(zip: Buffer): AsyncGenerator<Cell[]> {
  const entries = zipEntries(zip);
  const strings = sharedStrings(zip, entries);
  const sheet = [...entries.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, "en", { numeric: true }))[0];
  if (!sheet) throw new Error("The workbook has no sheet");
  const { data, deflated } = entryData(zip, entries.get(sheet)!);
  const source = Readable.from([data]);
  const stream = deflated ? source.pipe(createInflateRaw()) : source;
  stream.setEncoding("utf8");
  let buffer = "";
  for await (const chunk of stream as AsyncIterable<string>) {
    buffer += chunk;
    let end: number;
    while ((end = buffer.indexOf("</row>")) >= 0) {
      const start = buffer.lastIndexOf("<row", end);
      yield parseRow(buffer.slice(start, end), strings);
      buffer = buffer.slice(end + 6);
    }
    // Self-closing empty rows carry nothing.
    buffer = buffer.replace(/<row\b[^>]*\/>/g, "");
  }
}

/** A day from a cell: an Excel serial day number, or text as "2027-05-15", "15-05-2027" or "15.05.2027". */
export function cellDay(cell: Cell): string | null {
  if (typeof cell === "number" && Number.isFinite(cell) && cell > 0) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(cell) * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  if (typeof cell !== "string") return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(cell.trim());
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const pl = /^(\d{1,2})[.-](\d{1,2})[.-](\d{4})/.exec(cell.trim());
  return pl ? `${pl[3]}-${pl[2]!.padStart(2, "0")}-${pl[1]!.padStart(2, "0")}` : null;
}
