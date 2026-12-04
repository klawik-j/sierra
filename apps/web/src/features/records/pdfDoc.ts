import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import boldUrl from "./fonts/Figtree-Bold.ttf?url";
import regularUrl from "./fonts/Figtree-Regular.ttf?url";
import type { PdfModel } from "./pdfModel";

/*
 * Draws a PdfModel with jsPDF in the browser: nothing is generated on the server. This module and the library are
 * loaded only when a PDF is asked for. The font is Figtree (the app's own, SIL Open Font License), cut down to Latin
 * letters with Polish ones; jsPDF embeds only the glyphs used.
 */

const MARGIN = 12;
const ink = [28, 36, 32] as const;
const muted = [91, 101, 94] as const;
const primary = [47, 107, 63] as const;
const soft = [241, 238, 230] as const;
const missingFill = [251, 230, 227] as const;
const line = [224, 219, 207] as const;

let fonts: Promise<[string, string]> | null = null;

async function base64(url: string) {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function loadFonts() {
  fonts ??= Promise.all([base64(regularUrl), base64(boldUrl)]).catch((err: unknown) => {
    fonts = null;
    throw err;
  });
  return fonts;
}

/** The PDF as bytes. `image` returns a JPEG of a photo, or null when it cannot be read. */
export async function renderPdf(model: PdfModel, image?: (fileId: string) => Promise<Uint8Array | null>): Promise<Uint8Array<ArrayBuffer>> {
  const [regular, bold] = await loadFonts();
  const doc = new jsPDF({ orientation: model.orientation, unit: "mm", format: "a4", compress: true });
  doc.addFileToVFS("Figtree-Regular.ttf", regular);
  doc.addFont("Figtree-Regular.ttf", "Figtree", "normal");
  doc.addFileToVFS("Figtree-Bold.ttf", bold);
  doc.addFont("Figtree-Bold.ttf", "Figtree", "bold");
  doc.setProperties({ title: model.fileTitle, subject: model.title, creator: "Sierra", author: model.subtitle });
  doc.setLanguage("pl");
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const inner = width - 2 * MARGIN;

  // Header: a green rule, the title, the farm, then the facts (right column on landscape, a row on portrait).
  doc.setFillColor(...primary);
  doc.rect(MARGIN, MARGIN, 18, 1.4, "F");
  doc.setTextColor(...ink);
  doc.setFont("Figtree", "bold");
  doc.setFontSize(model.orientation === "landscape" ? 17 : 18);
  const titleLines = doc.splitTextToSize(model.title, model.orientation === "landscape" ? inner * 0.62 : inner) as string[];
  let y = MARGIN + 9;
  doc.text(titleLines, MARGIN, y);
  y += titleLines.length * 7;
  doc.setFontSize(11);
  doc.text(model.subtitle, MARGIN, y);
  y += 5;
  doc.setFont("Figtree", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...muted);
  for (const l of model.lines) {
    doc.text(l, MARGIN, y);
    y += 4.5;
  }
  if (model.orientation === "landscape") {
    let fy = MARGIN + 4;
    for (const [label, value] of model.facts) {
      doc.setFont("Figtree", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...muted);
      doc.text(label, width - MARGIN, fy, { align: "right" });
      doc.setFont("Figtree", "bold");
      doc.setFontSize(10);
      doc.setTextColor(...ink);
      doc.text(value, width - MARGIN, fy + 4.3, { align: "right" });
      fy += 10;
    }
    y = Math.max(y, fy - 4);
  } else {
    y += 2;
    const col = inner / 2;
    model.facts.forEach(([label, value], i) => {
      const x = MARGIN + (i % 2) * col;
      const top = y + Math.floor(i / 2) * 11;
      doc.setFont("Figtree", "normal");
      doc.setFontSize(8);
      doc.setTextColor(...muted);
      doc.text(label, x, top);
      doc.setFont("Figtree", "bold");
      doc.setFontSize(10);
      doc.setTextColor(...ink);
      doc.text(doc.splitTextToSize(value, col - 4)[0] as string, x, top + 4.5);
    });
    y += Math.ceil(model.facts.length / 2) * 11;
  }
  y += 3;

  for (const table of model.tables) {
    if (table.title) {
      if (y > height - 40) {
        doc.addPage();
        y = MARGIN + 4;
      }
      doc.setFont("Figtree", "bold");
      doc.setFontSize(11.5);
      doc.setTextColor(...ink);
      doc.text(table.title, MARGIN, y + 4);
      y += 6.5;
    }
    if (!table.body.length) {
      doc.setFont("Figtree", "normal");
      doc.setFontSize(9);
      doc.setTextColor(...muted);
      doc.text(table.empty ?? "—", MARGIN, y + 3.5);
      y += 10;
      continue;
    }
    const total = table.widths.reduce((a, b) => a + b, 0);
    autoTable(doc, {
      startY: y,
      margin: { left: MARGIN, right: MARGIN, top: MARGIN + 4, bottom: MARGIN + 8 },
      head: [table.head],
      body: table.body.map((row) => row.map((c) => ({ content: c.text, styles: c.missing ? { fillColor: [...missingFill] } : {} }))),
      columnStyles: Object.fromEntries(table.widths.map((w, i) => [i, { cellWidth: (w / total) * inner }])),
      styles: { font: "Figtree", fontSize: model.orientation === "landscape" ? 7.6 : 8.2, cellPadding: 1.6, textColor: [...ink], lineColor: [...line], lineWidth: 0.15, valign: "top", overflow: "linebreak" },
      headStyles: { font: "Figtree", fontStyle: "bold", fillColor: [...primary], textColor: [255, 255, 255], fontSize: model.orientation === "landscape" ? 7.4 : 8 },
      alternateRowStyles: { fillColor: [...soft] },
      theme: "grid",
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  }

  if (model.photos?.length && image) {
    const size = (inner - 3 * 4) / 4;
    const loaded = await Promise.all(model.photos.map(async (p) => ({ ...p, data: await image(p.fileId).catch(() => null) })));
    const shown = loaded.filter((p) => p.data);
    if (shown.length) {
      if (y > height - size - 30) {
        doc.addPage();
        y = MARGIN + 4;
      }
      doc.setFont("Figtree", "bold");
      doc.setFontSize(11.5);
      doc.setTextColor(...ink);
      doc.text(model.photosTitle ?? "", MARGIN, y + 4);
      y += 7;
      shown.forEach((p, i) => {
        if (i % 4 === 0 && i > 0) y += size * 0.75 + 9;
        if (y + size * 0.75 + 8 > height - MARGIN - 8) {
          doc.addPage();
          y = MARGIN + 4;
        }
        const x = MARGIN + (i % 4) * (size + 4);
        const props = doc.getImageProperties(p.data!);
        const scale = Math.min(size / props.width, (size * 0.75) / props.height);
        const w = props.width * scale;
        const h = props.height * scale;
        doc.setFillColor(...soft);
        doc.rect(x, y, size, size * 0.75, "F");
        doc.addImage(p.data!, "JPEG", x + (size - w) / 2, y + (size * 0.75 - h) / 2, w, h);
        doc.setFont("Figtree", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(...muted);
        doc.text(p.caption, x, y + size * 0.75 + 3.6);
      });
      y += size * 0.75 + 10;
    }
  }

  if (model.note || model.signature) {
    if (y > height - 42) {
      doc.addPage();
      y = MARGIN + 4;
    }
    if (model.note) {
      doc.setFont("Figtree", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...muted);
      const note = doc.splitTextToSize(model.note, model.signature ? inner * 0.55 : inner) as string[];
      doc.text(note, MARGIN, y + 3);
    }
    if (model.signature) {
      const sx = width - MARGIN - 80;
      doc.setDrawColor(...muted);
      doc.setLineWidth(0.2);
      doc.setLineDashPattern([0.6, 0.8], 0);
      doc.line(sx, y + 16, width - MARGIN, y + 16);
      doc.setLineDashPattern([], 0);
      doc.setFontSize(8);
      doc.text(model.signature, sx + 40, y + 20, { align: "center" });
    }
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...line);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, height - MARGIN + 1, width - MARGIN, height - MARGIN + 1);
    doc.setFont("Figtree", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...muted);
    doc.text(doc.splitTextToSize(model.footer, inner * 0.75)[0] as string, MARGIN, height - MARGIN + 5);
    doc.text(model.pageOf.replace("{page}", String(page)).replace("{pages}", String(pages)), width - MARGIN, height - MARGIN + 5, { align: "right" });
  }
  return new Uint8Array(doc.output("arraybuffer"));
}
