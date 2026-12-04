import type { ProductUnit, RegisterDoseUnit, RegisterStatus } from "./enums";

/** Lower case without Polish diacritics, so "zyto" finds "żyto" and "CHLORMEKWAT" finds "chlormekwatu". */
export const foldText = (s: string) =>
  s
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

const AMOUNT = String.raw`(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+(?:[.,]\d+)?))?`;
const PER_HA = new RegExp(String.raw`${AMOUNT}\s*(l|ml|kg|g)\s*/\s*ha\b`, "gi");
const ONLY_DOSE = new RegExp(String.raw`^\s*${AMOUNT}\s*(l|ml|kg|g)\s*/\s*ha\s*\.?\s*$`, "i");
const num = (s: string) => Number(s.replace(",", "."));

/**
 * The highest dose per hectare for one application in a label's dose text ("Maksymalna dawka dla jednorazowego
 * zastosowania: 0,8 l/ha"). Lines under "Maksymalna" count; without one, the top of the recommended range ("Zalecana
 * dawka: 0,33-0,65 l/ha"), which is the most the label allows. A text that is only a dose ("1 l/ha") is that dose.
 * Variants ("odmiany skłonne do wylegania: 2,1 l/ha") give the largest. Null when the text does not say it plainly: no
 * per-hectare dose (g/m², ml per 100 kg of seed, a concentration), a tank mix with other products, mixed units, or a
 * value under no "maximum" or "recommended" heading.
 */
export function parseLabelDose(text: string | null | undefined): { maxDose: number; unit: RegisterDoseUnit } | null {
  if (!text) return null;
  const lines = text.replace(/_x000D_/g, "").split(/\r?\n/);
  const only = lines.filter((l) => l.trim()).length === 1 ? ONLY_DOSE.exec(lines.find((l) => l.trim())!) : null;
  if (only) return { maxDose: num(only[2] ?? only[1]!), unit: only[3]!.toLowerCase() as RegisterDoseUnit };
  const found = { max: [] as [number, string][], rec: [] as [number, string][] };
  let mode: "max" | "rec" | null = null;
  for (const line of lines) {
    if (/maksymaln/i.test(line)) mode = "max";
    else if (/zalecan/i.test(line)) mode = "rec";
    const values = [...line.matchAll(PER_HA)].map((m) => [num(m[2] ?? m[1]!), m[3]!.toLowerCase()] as [number, string]);
    if (!values.length) continue;
    if (!mode || /\+/.test(line)) return null;
    found[mode].push(...values);
  }
  const values = found.max.length ? found.max : found.rec;
  if (!values.length || new Set(values.map((v) => v[1])).size > 1 || values.some((v) => !Number.isFinite(v[0]) || v[0] <= 0)) return null;
  return { maxDose: Math.max(...values.map((v) => v[0])), unit: values[0]![1] as RegisterDoseUnit };
}

/** Where a register product stands on `day` (YYYY-MM-DD); see `registerStatuses`. */
export function registerStatusAt(entry: { authorisedUntil: string | null; saleUntil: string | null; useUntil: string | null; withdrawnOn: string | null }, day: string): RegisterStatus {
  if (entry.withdrawnOn && day >= entry.withdrawnOn) return "withdrawn";
  if (!entry.authorisedUntil || day <= entry.authorisedUntil) return "authorised";
  if (entry.saleUntil && day <= entry.saleUntil) return "sale_off";
  if (entry.useUntil && day <= entry.useUntil) return "use_up";
  return "expired";
}

/** The last day the product may be used, as far as the register says (null: no end given). */
export const registerUseUntil = (entry: { authorisedUntil: string | null; saleUntil: string | null; useUntil: string | null }) => entry.useUntil ?? entry.saleUntil ?? entry.authorisedUntil;

const sizes: Record<string, readonly [string, number]> = { ml: ["volume", 0.001], l: ["volume", 1], g: ["mass", 0.001], kg: ["mass", 1], t: ["mass", 1000] };

/** A dose in a product's unit expressed in a label's unit; null when they do not convert (litres and kilograms). */
export function doseInUnit(dose: number, from: ProductUnit, to: RegisterDoseUnit): number | null {
  const a = sizes[from];
  const b = sizes[to];
  if (!a || !b || a[0] !== b[0]) return null;
  return (dose * a[1]) / b[1];
}

/** The unit a new farm product picked from the register gets: the one most of its labels dose in, else litres. */
export function registerUnit(units: (RegisterDoseUnit | null)[]): ProductUnit {
  const counts = new Map<RegisterDoseUnit, number>();
  for (const u of units) if (u) counts.set(u, (counts.get(u) ?? 0) + 1);
  let best: RegisterDoseUnit = "l";
  let n = 0;
  for (const [u, c] of counts) if (c > n) [best, n] = [u, c];
  return best;
}

/** An authorisation number written for comparison: "R-16/2024 h.r." and "r-16/2024 hr" are the same. */
export const registrationKey = (no: string) => foldText(no).replace(/[^a-z0-9/-]/g, "");
