import { spreadLine, suggestCrop, type CropDto, type ProductUnit, type TreatmentDto, type TreatmentKind } from "@sierra/shared";
import type { TFn } from "../../core/i18n";

/*
 * Logic of treatments on several fields and of planned treatments, kept apart from the screens so it is unit-tested.
 */

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** One line of a treatment log: the records of a treatment saved on several fields together, or a single record. */
export interface TreatmentEntry {
  key: string;
  groupId: string | null;
  items: TreatmentDto[];
}

/** Records of one group make one entry, standing where its first record is; the order of the list is kept. */
export function groupEntries(list: readonly TreatmentDto[]): TreatmentEntry[] {
  const out: TreatmentEntry[] = [];
  const byGroup = new Map<string, TreatmentEntry>();
  for (const t of list) {
    const existing = t.groupId ? byGroup.get(t.groupId) : undefined;
    if (existing) {
      existing.items.push(t);
      continue;
    }
    const entry: TreatmentEntry = { key: t.groupId ?? t.id, groupId: t.groupId, items: [t] };
    if (t.groupId) byGroup.set(t.groupId, entry);
    out.push(entry);
  }
  return out;
}

export interface ProductTotal {
  productId: string;
  productName: string;
  unit: ProductUnit;
  /** On all the fields together: what goes into the sprayer or the spreader. */
  quantity: number;
  /** Per hectare when every field got the same dose, else null. */
  dose: number | null;
}

/** Hectares, fields and each product's total of an entry. */
export function entryTotals(items: readonly TreatmentDto[]) {
  const products = new Map<string, ProductTotal>();
  for (const t of items)
    for (const p of t.products) {
      const total = products.get(p.productId);
      if (!total) products.set(p.productId, { productId: p.productId, productName: p.productName, unit: p.unit, quantity: p.quantity, dose: p.dose });
      else {
        total.quantity += p.quantity;
        if (total.dose !== p.dose) total.dose = null;
      }
    }
  for (const total of products.values()) {
    total.quantity = round(total.quantity, 6);
    if (items.some((t) => !t.products.some((p) => p.productId === total.productId))) total.dose = null;
  }
  return { areaHa: round(items.reduce((sum, t) => sum + t.areaHa, 0), 4), fields: new Set(items.map((t) => t.fieldId)).size, products: [...products.values()] };
}

/** Whether every record of an entry has the same products with the same doses (a group edit can then show them as they are). */
export function sameDoses(items: readonly TreatmentDto[]) {
  const key = (t: TreatmentDto) => t.products.map((p) => `${p.productId}:${p.dose}`).join("|");
  return items.every((t) => key(t) === key(items[0]!));
}

/** The same day a year later; 29 February becomes 28 February. */
export function nextYear(date: string) {
  const [y, m, d] = date.split("-");
  const year = Number(y) + 1;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return `${year}-${m}-${m === "02" && d === "29" && !leap ? "28" : d}`;
}

/** For each field, the crop work of this kind on this day is most likely for (as the form suggests it), or null. */
export function suggestedCrops(fieldIds: readonly string[], crops: readonly CropDto[], date: string, kind: TreatmentKind) {
  return new Map(
    fieldIds.map((id) => [
      id,
      suggestCrop(
        crops.filter((c) => c.fieldId === id),
        date,
        kind,
      ),
    ]),
  );
}

export interface CropGroup {
  /** The crop code (the farm's name too for `other`), or `none`. */
  key: string;
  crop: CropDto | null;
  fieldIds: string[];
}

/** Fields by the crop they grow for this work ("all fields with winter wheat"), the biggest group first, fields without a crop last. */
export function cropGroups(fieldIds: readonly string[], suggested: ReadonlyMap<string, CropDto | null>): CropGroup[] {
  const groups = new Map<string, CropGroup>();
  for (const id of fieldIds) {
    const crop = suggested.get(id) ?? null;
    const key = !crop ? "none" : crop.crop === "other" ? `other:${crop.name ?? ""}` : crop.crop;
    const group = groups.get(key) ?? { key, crop, fieldIds: [] };
    group.fieldIds.push(id);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => Number(a.key === "none") - Number(b.key === "none") || b.fieldIds.length - a.fieldIds.length);
}

/** One tap on a group of fields: picks them all, or drops them all when every one is picked already. */
export function toggleAll(selected: readonly string[], ids: readonly string[]) {
  if (ids.every((id) => selected.includes(id))) return selected.filter((id) => !ids.includes(id));
  return [...selected, ...ids.filter((id) => !selected.includes(id))];
}

/**
 * A shared product line on each field, as the form shows it before saving: a dose gives each field its own total,
 * a total is spread over the fields by area. Null where it cannot be worked out yet (no area, nothing typed).
 */
export function splitLine(dose: number | null, total: number | null, areas: readonly (number | null)[]): (number | null)[] {
  const valid = (a: number | null): a is number => a !== null && a > 0;
  if (dose !== null && dose > 0) return areas.map((a) => (valid(a) ? round(dose * a, 6) : null));
  if (total === null || total <= 0 || !areas.length || !areas.every(valid)) return areas.map(() => null);
  return spreadLine(null, total, areas as number[]).map((x) => x.quantity);
}

export interface PlanFmt {
  day: (d: string) => string;
  ha: (n: number) => string;
  number: (n: number) => string;
}

/**
 * The ticket a plan becomes for whoever does the work: the fields and their area in the title, the day, the products
 * with dose and the amount to load, the spray volume and the reason in the description, and a checklist item per field.
 */
export function planTicket(t: TFn, fmt: PlanFmt, items: readonly TreatmentDto[], cropLabel: (t: TreatmentDto) => string | null) {
  const first = items[0]!;
  const kind = t(`treatmentKind.${first.kind}`);
  const totals = entryTotals(items);
  const unit = (u: ProductUnit) => t(`unit.${u}`);
  const title = items.length <= 3 ? t("plan.ticketTitle", { kind, fields: items.map((i) => i.fieldName).join(", ") }) : t("plan.ticketTitleMany", { kind, n: items.length, area: fmt.ha(totals.areaHa) });
  const lines = [t("plan.ticketDate", { date: fmt.day(first.date) }), t("plan.ticketArea", { area: fmt.ha(totals.areaHa), n: totals.fields })];
  if (totals.products.length) {
    lines.push("", t("plan.ticketProducts"));
    for (const p of totals.products) lines.push(`• ${p.productName}: ${p.dose !== null ? `${fmt.number(p.dose)} ${unit(p.unit)}/ha, ` : ""}${t("plan.ticketTotal", { value: `${fmt.number(p.quantity)} ${unit(p.unit)}` })}`);
  }
  if (first.waterLPerHa) lines.push("", t("plan.ticketWater", { dose: fmt.number(first.waterLPerHa), total: fmt.number(round(first.waterLPerHa * totals.areaHa, 1)) }));
  if (first.reason) lines.push(t("plan.ticketReason", { reason: first.reason }));
  if (first.notes) lines.push("", first.notes);
  const checklist = items.map((i) => {
    const crop = cropLabel(i);
    const amounts = i.products.map((p) => `${p.productName} ${fmt.number(p.quantity)} ${unit(p.unit)}`).join(", ");
    return [`${i.fieldName} – ${fmt.ha(i.areaHa)}${crop ? ` (${crop})` : ""}`, amounts].filter(Boolean).join(": ").slice(0, 300);
  });
  return { title: title.slice(0, 200), description: lines.join("\n"), checklist };
}
