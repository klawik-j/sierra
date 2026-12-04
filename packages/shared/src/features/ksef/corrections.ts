import { lineKey } from "./matching";

/*
 * A correction invoice (faktura korygująca) changes lines of an invoice the farm approved before. Sellers write it in
 * one of two ways, both read the same here:
 * - the state before (rows marked StanPrzed) and the state after: the change is after minus before;
 * - the difference only: rows with the quantities and amounts to add (negative to take off).
 * Rows are matched to the original's lines by their text (or, for a row without text, by line number). The change of
 * each original line is then applied to what that line became: its purchase line or its cost.
 */

export interface CorrectedLine {
  id: string;
  position: number;
  description: string;
  quantity: number | null;
  netAmount: number;
  grossAmount: number;
}

export interface CorrectionRow extends CorrectedLine {
  before: boolean;
}

export interface LineChange {
  quantity: number;
  netAmount: number;
  grossAmount: number;
}

export interface CorrectionGroup extends LineChange {
  /** The row that stands for the group: the first row after the change, else the first row. Decisions name it. */
  rowId: string;
  description: string;
}

export interface CorrectionPlan {
  /** Changes of the original's lines, by line id. */
  changes: Map<string, LineChange>;
  /** Changes that match no line of the original: a new item to decide on, or something that cannot be applied. */
  unmatched: CorrectionGroup[];
}

const groupKey = (row: { description: string; position: number }) => lineKey(row.description) || `#${row.position}`;
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const isZero = (c: LineChange) => c.quantity === 0 && c.netAmount === 0 && c.grossAmount === 0;

export function planCorrection(original: readonly CorrectedLine[], rows: readonly CorrectionRow[]): CorrectionPlan {
  const groups = new Map<string, CorrectionGroup>();
  for (const row of rows) {
    const key = groupKey(row);
    const sign = row.before ? -1 : 1;
    const g = groups.get(key) ?? { rowId: row.id, description: row.description, quantity: 0, netAmount: 0, grossAmount: 0 };
    if (!groups.has(key) || (!row.before && rows.find((r) => r.id === g.rowId)?.before)) g.rowId = row.id;
    g.quantity = round6(g.quantity + sign * (row.quantity ?? 0));
    g.netAmount += sign * row.netAmount;
    g.grossAmount += sign * row.grossAmount;
    groups.set(key, g);
  }
  const changes = new Map<string, LineChange>();
  const unmatched: CorrectionGroup[] = [];
  for (const [key, g] of groups) {
    if (isZero(g)) continue;
    const target = key.startsWith("#") ? original.find((l) => `#${l.position}` === key) : original.find((l) => lineKey(l.description) === key);
    if (!target) {
      unmatched.push(g);
      continue;
    }
    const prev = changes.get(target.id) ?? { quantity: 0, netAmount: 0, grossAmount: 0 };
    changes.set(target.id, { quantity: round6(prev.quantity + g.quantity), netAmount: prev.netAmount + g.netAmount, grossAmount: prev.grossAmount + g.grossAmount });
  }
  return { changes, unmatched };
}

/**
 * A purchase line after a change of its invoice line. The purchase line's quantity is the invoice line's times a
 * fixed ratio (the unit conversion or pack size chosen at approval), so the change scales the same way. Null when
 * nothing is left of it (it is removed); throws when amounts would go below zero.
 */
export function changedAmounts(current: { quantity: number; netAmount: number; grossAmount: number }, invoiceQuantity: number | null, change: LineChange) {
  const ratio = invoiceQuantity && invoiceQuantity > 0 ? current.quantity / invoiceQuantity : 1;
  const quantity = round6(current.quantity + change.quantity * ratio);
  const netAmount = current.netAmount + change.netAmount;
  const grossAmount = current.grossAmount + change.grossAmount;
  if (quantity < 0 || netAmount < 0 || grossAmount < 0 || (quantity === 0 && (netAmount !== 0 || grossAmount !== 0))) throw new RangeError("The correction does not leave a line that can be priced");
  return quantity === 0 ? null : { quantity, netAmount, grossAmount };
}

/** A cost after a change of its invoice line: null when nothing is left; throws when it would go below zero. */
export function changedCost(current: { netAmount: number; grossAmount: number }, change: LineChange) {
  const netAmount = current.netAmount + change.netAmount;
  const grossAmount = current.grossAmount + change.grossAmount;
  if (netAmount < 0 || grossAmount < 0) throw new RangeError("The correction takes off more than the cost was");
  return netAmount === 0 && grossAmount === 0 ? null : { netAmount, grossAmount };
}
