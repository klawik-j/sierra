import type { Cell } from "./xlsx";

/** A table as the exports write it: a header and rows of text, numbers and empty cells. */
export interface Table {
  header: string[];
  rows: Cell[][];
}

/**
 * The table as CSV in UTF-8 with a byte order mark, so Excel reads Polish letters. Polish spreadsheets expect ";" and
 * a decimal comma, English ones "," and a dot. Text is quoted; text that a spreadsheet would run as a formula gets an
 * apostrophe in front.
 */
export function csv(table: Table, locale: "pl" | "en") {
  const sep = locale === "pl" ? ";" : ",";
  const cell = (v: Cell) => {
    if (v === null) return "";
    if (typeof v === "number") return locale === "pl" ? String(v).replace(".", ",") : String(v);
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  return `\ufeff${[table.header, ...table.rows].map((r) => r.map(cell).join(sep)).join("\r\n")}\r\n`;
}

export const mime = {
  csv: "text/csv;charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  json: "application/json;charset=utf-8",
  pdf: "application/pdf",
} as const;

/** Hands a file to the browser as a download. */
export function saveFile(fileName: string, content: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A name safe in a file name on every system: "Ewidencja-SOR-Gospodarstwo-Kowalski-2027". */
export const fileSlug = (...parts: (string | number)[]) =>
  parts
    .map((p) =>
      String(p)
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replaceAll("ł", "l")
        .replaceAll("Ł", "L")
        .replace(/[^A-Za-z0-9.]+/g, "-")
        .replace(/^-+|-+$/g, ""),
    )
    .filter(Boolean)
    .join("-");
