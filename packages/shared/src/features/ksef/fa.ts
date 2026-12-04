import { grossOf, netOf, share } from "../economics";
import { parseXml, XmlError, type XmlElement } from "../lpis";
import { ksefInvoiceKinds, type KsefInvoiceKind } from "./enums";

/*
 * Reads an invoice in the ministry's structured form FA(3) (schema http://crd.gov.pl/wzor/2025/06/25/13775/, the only
 * one KSeF accepts on production since 1 February 2026; FA(2) has the same parts Sierra reads). Only what a purchase
 * needs is read: the seller and buyer, the number and dates, the totals, the lines (FaWiersz) and, for a correction,
 * which invoice it corrects. Elements are matched by local name, so the namespace prefix does not matter.
 */

export class KsefParseError extends Error {}

export interface FaLine {
  /** NrWierszaFa: the line's number on the invoice. */
  position: number;
  /** P_7: what was sold, as the seller wrote it. Empty only on a correction's line that changes amounts alone. */
  description: string;
  /** Indeks (the seller's code), GTIN, CN: help to recognise the same item next time. */
  code: string | null;
  /** P_8A: the unit as written ("szt.", "kg", "t", "l"). */
  unit: string | null;
  /** P_8B. Null when the line has none (services billed as a sum). */
  quantity: number | null;
  /** P_9A (or P_9B on an invoice priced gross), per unit. */
  unitPrice: number | null;
  /** Whole grosze. Negative on a correction's line that takes something off. */
  netAmount: number;
  grossAmount: number;
  /** P_12 as written: "23", "8", "5", "0 KR", "zw", "np I", ... Null when the line names none. */
  vatRate: string | null;
  /** StanPrzed: the line shows the state before a correction (its amounts are taken away). */
  before: boolean;
}

export interface FaInvoice {
  /** `kodSystemowy` of the form, e.g. "FA (3)". */
  form: string;
  kind: KsefInvoiceKind;
  /** P_2: the seller's invoice number. */
  number: string;
  /** P_1: day of issue. */
  issueDate: string;
  /** P_6: day of delivery when it differs from the issue day. */
  deliveryDate: string | null;
  currency: string;
  seller: { nip: string | null; name: string | null };
  buyer: { nip: string | null; name: string | null };
  /** Whole grosze: P_13_x added up, P_14_x added up, P_15. */
  netTotal: number;
  vatTotal: number;
  grossTotal: number;
  /** A correction: the invoices it corrects (KSeF number when it had one, the seller's number, its day). */
  corrects: { ksefNumber: string | null; number: string | null; issueDate: string | null }[];
  correctionReason: string | null;
  lines: FaLine[];
}

const child = (el: XmlElement | undefined, name: string) => el?.children.find((c) => c.name === name);
const children = (el: XmlElement | undefined, name: string) => el?.children.filter((c) => c.name === name) ?? [];
const textOf = (el: XmlElement | undefined, name: string) => child(el, name)?.text || null;

const AMOUNT = /^(-?)(\d{1,18})(?:\.(\d{1,2}))?$/;

/** A decimal amount ("1234.5", "-12.34") as whole grosze, exactly; null when the text is not one. */
export function grosze(text: string | null | undefined): number | null {
  const m = AMOUNT.exec((text ?? "").trim());
  if (!m) return null;
  const value = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] && value ? -value : value;
}

function decimal(text: string | null | undefined): number | null {
  const t = (text ?? "").trim();
  if (!/^-?\d{1,18}(\.\d{1,8})?$/.test(t)) return null;
  return Number(t);
}

/**
 * A line's net and gross. Lines priced net give P_11 (net value); lines of an invoice priced gross (art. 106e ust. 7
 * and 8) give P_11A. The VAT is P_11Vat when the seller wrote it, else worked out from the rate.
 */
function lineAmounts(row: XmlElement, rate: string | null): { netAmount: number; grossAmount: number } {
  const vat = grosze(textOf(row, "P_11Vat"));
  const net = grosze(textOf(row, "P_11"));
  if (net !== null) return { netAmount: net, grossAmount: vat !== null ? net + vat : grossOf(net, rate) };
  const gross = grosze(textOf(row, "P_11A"));
  if (gross !== null) return { netAmount: vat !== null ? gross - vat : netOf(gross, rate), grossAmount: gross };
  // Neither value: the unit price times the quantity, rounded to the grosz.
  const price = decimal(textOf(row, "P_9A"));
  const quantity = decimal(textOf(row, "P_8B"));
  if (price !== null && quantity !== null) {
    const value = share(Math.round(price * 1e8), BigInt(Math.round(quantity * 1e6)), 1_000_000n * 1_000_000n);
    return { netAmount: value, grossAmount: grossOf(value, rate) };
  }
  return { netAmount: 0, grossAmount: 0 };
}

function readLine(row: XmlElement, index: number): FaLine {
  const rate = textOf(row, "P_12");
  return {
    position: Number(textOf(row, "NrWierszaFa")) || index + 1,
    description: (textOf(row, "P_7") ?? "").replace(/\s+/g, " ").trim(),
    code: textOf(row, "Indeks") ?? textOf(row, "GTIN") ?? textOf(row, "CN"),
    unit: textOf(row, "P_8A"),
    quantity: decimal(textOf(row, "P_8B")),
    unitPrice: decimal(textOf(row, "P_9A")) ?? decimal(textOf(row, "P_9B")),
    ...lineAmounts(row, rate),
    vatRate: rate,
    before: textOf(row, "StanPrzed") === "1",
  };
}

const sumOf = (fa: XmlElement, names: readonly string[]) => names.reduce((sum, n) => sum + (grosze(textOf(fa, n)) ?? 0), 0);

const NET_FIELDS = ["P_13_1", "P_13_2", "P_13_3", "P_13_4", "P_13_5", "P_13_6_1", "P_13_6_2", "P_13_6_3", "P_13_7", "P_13_8", "P_13_9", "P_13_10", "P_13_11"];
const VAT_FIELDS = ["P_14_1", "P_14_2", "P_14_3", "P_14_4", "P_14_5"];

function party(el: XmlElement | undefined) {
  const id = child(el, "DaneIdentyfikacyjne");
  return { nip: textOf(id, "NIP"), name: textOf(id, "Nazwa")?.replace(/\s+/g, " ") ?? null };
}

/** Reads an FA invoice; throws `KsefParseError` for a file that is not one. */
export function parseFa(xml: string): FaInvoice {
  let root: XmlElement;
  try {
    root = parseXml(xml);
  } catch (err) {
    throw new KsefParseError(err instanceof XmlError ? err.message : "Not XML");
  }
  if (root.name !== "Faktura") throw new KsefParseError(`Not an FA invoice: <${root.name}>`);
  const fa = child(root, "Fa");
  const number = textOf(fa, "P_2");
  const issueDate = textOf(fa, "P_1");
  if (!fa || !number || !issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) throw new KsefParseError("The invoice has no number or day of issue");
  const kindText = textOf(fa, "RodzajFaktury") ?? "VAT";
  const kind = (ksefInvoiceKinds as readonly string[]).includes(kindText) && kindText !== "other" ? (kindText as KsefInvoiceKind) : "other";
  const delivery = textOf(fa, "P_6");
  return {
    form: child(child(root, "Naglowek"), "KodFormularza")?.attrs.kodSystemowy ?? "FA",
    kind,
    number,
    issueDate,
    deliveryDate: delivery && /^\d{4}-\d{2}-\d{2}$/.test(delivery) && delivery !== issueDate ? delivery : null,
    currency: textOf(fa, "KodWaluty") ?? "PLN",
    seller: party(child(root, "Podmiot1")),
    buyer: party(child(root, "Podmiot2")),
    netTotal: sumOf(fa, NET_FIELDS),
    vatTotal: sumOf(fa, VAT_FIELDS),
    grossTotal: grosze(textOf(fa, "P_15")) ?? 0,
    corrects: children(fa, "DaneFaKorygowanej").map((d) => ({ ksefNumber: textOf(d, "NrKSeFFaKorygowanej"), number: textOf(d, "NrFaKorygowanej"), issueDate: textOf(d, "DataWystFaKorygowanej") })),
    correctionReason: textOf(fa, "PrzyczynaKorekty"),
    lines: children(fa, "FaWiersz").map(readLine),
  };
}
