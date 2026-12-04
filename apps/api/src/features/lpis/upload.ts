import type { FastifyRequest } from "fastify";
import { decodeGml, GmlError, LPIS_FILE_EXTENSIONS, LPIS_MAX_FILE_BYTES, parseAidGml, type AidGml } from "@sierra/shared";
import { badRequest, HttpError } from "../../core/errors.js";
import { zipEntries, ZipError } from "./zip.js";

/** What a GML may unpack to from a ZIP: far more than any farm's application, far less than the server's memory. */
const MAX_UNPACKED_BYTES = 60 * 1024 * 1024;

export interface LpisUpload {
  fileName: string;
  field(name: string): string;
  /** Reads the file's parcels (the same file read twice gives the same answer). */
  parse(options?: { swapAxes?: boolean }): AidGml;
}

const isZip = (b: Buffer) => b.length >= 4 && b.readUInt32LE(0) === 0x04034b50;

/** The GML inside a ZIP: the one file named like the parcels' export, else the only (or largest) .gml/.xml in it. */
function fromZip(buffer: Buffer) {
  let entries;
  try {
    entries = zipEntries(buffer, MAX_UNPACKED_BYTES).filter((e) => /\.(gml|xml)$/i.test(e.name) && !e.name.startsWith("__MACOSX/"));
  } catch (err) {
    if (err instanceof ZipError) throw badRequest("lpis_bad_zip", err.message);
    throw err;
  }
  if (!entries.length) throw badRequest("lpis_zip_no_gml", "The ZIP holds no GML file");
  const wanted = entries.find((e) => /uprawy|dzialk|rolne/i.test(e.name)) ?? [...entries].sort((a, b) => b.size - a.size)[0]!;
  try {
    return { name: wanted.name.split("/").pop()!, bytes: wanted.read() };
  } catch (err) {
    if (err instanceof ZipError) throw new HttpError(err.message.includes("too large") ? 413 : 400, err.message.includes("too large") ? "too_large" : "lpis_bad_zip", err.message);
    throw err;
  }
}

/**
 * The uploaded application file: text fields first, then one `file` part. Kept in memory for this request only; it is
 * never written anywhere.
 */
export async function readLpisUpload(req: FastifyRequest): Promise<LpisUpload> {
  const part = await req.file({ limits: { fileSize: LPIS_MAX_FILE_BYTES, files: 1 } });
  if (!part) throw badRequest("validation", "file: missing");
  const buffer = await part.toBuffer();
  const name = (part.filename || "wniosek.gml").slice(0, 200);
  const lower = name.toLowerCase();
  if (!LPIS_FILE_EXTENSIONS.some((ext) => lower.endsWith(ext))) throw new HttpError(415, "lpis_file_type", "Upload the GML file exported from eWniosekPlus (.gml), or a ZIP holding it");
  let bytes: Uint8Array = buffer;
  let fileName = name;
  if (isZip(buffer)) ({ name: fileName, bytes } = fromZip(buffer));
  else if (lower.endsWith(".zip")) throw badRequest("lpis_bad_zip", "Not a ZIP archive");
  const text = decodeGml(bytes);
  const field = (key: string) => {
    const f = part.fields[key];
    const one = Array.isArray(f) ? f[0] : f;
    return one && "value" in one && typeof one.value === "string" ? one.value : "";
  };
  return {
    fileName,
    field,
    parse(options) {
      try {
        return parseAidGml(text, options);
      } catch (err) {
        if (err instanceof GmlError) throw badRequest(err.code, err.message);
        throw err;
      }
    },
  };
}
