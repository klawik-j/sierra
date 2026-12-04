import { Trash2 } from "lucide-react";
import { useState } from "react";
import { productUnits, sameUnitKind, stockEntryKinds, convertQuantity, type StockEntryDto, type StockEntryKind } from "@sierra/shared";
import { appendText, Button, DictateButton, Field, Group, Input, Modal, Segmented, Select, Textarea, tapHeightOptions, useConfirm } from "../../core/ui";
import { todayStr } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors } from "../../core/validation";
import { inputNumber, parseNumber } from "../fieldwork";
import { expectedOn, quantityText } from "./logic";
import { useStockDetail } from "./queries";

/** An opening stock or a count of one product: the quantity there was on a day, with what the records said and the correction it makes. */
export function StockEntryForm({ productId, entry, kind: initialKind, onClose }: { productId: string; entry?: StockEntryDto; kind?: StockEntryKind; onClose: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const detail = useStockDetail(productId);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<StockEntryKind>(entry?.kind ?? initialKind ?? "count");
  const [date, setDate] = useState(entry?.date ?? todayStr());
  const [quantity, setQuantity] = useState(inputNumber(entry?.quantity, locale));
  const [unit, setUnit] = useState(entry?.unit ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const form = useFormErrors({ date: t("stock.entry.date"), quantity: t("stock.entry.quantity"), unit: t("stock.entry.unit"), note: t("stock.entry.note") });
  const stock = detail.data;
  const productUnit = stock?.unit;
  const unitNow = unit || productUnit || "";
  const units = productUnit ? productUnits.filter((u) => sameUnitKind(u, productUnit)) : [];
  const typed = parseNumber(quantity);
  const expected = stock && date ? expectedOn(stock.movements, stock.unit, date, kind, entry?.id) : null;
  const counted = stock && typed !== null && typed >= 0 && unitNow ? convertQuantity(typed, unitNow as typeof stock.unit, stock.unit) : null;
  const difference = expected !== null && counted !== null ? Math.round((counted - expected) * 1e6) / 1e6 : null;
  const q = (n: number) => (stock ? quantityText(t, locale, n, stock.unit) : "");

  const submit = async () => {
    if (!stock) return;
    const errors: Record<string, string> = {};
    if (!date) errors.date = t("invalid.required");
    if (typed === null || typed < 0) errors.quantity = t("invalid.value");
    if (!form.check(errors)) return;
    const body = { kind, date, quantity: typed ?? 0, unit: unitNow as typeof stock.unit, note };
    setBusy(true);
    const ok = entry ? await act(() => orgApi.put("/stock/entries/:id", { id: entry.id }, body), t("stock.entry.saved"), form) : await act(() => orgApi.post("/stock/:productId/entries", { productId }, body), t("stock.entry.saved"), form);
    setBusy(false);
    if (ok) onClose();
  };

  const remove = async () => {
    if (!entry || !(await confirm({ title: t("stock.entry.deleteTitle"), message: t("stock.entry.deleteText"), confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/stock/entries/:id", { id: entry.id }), t("stock.entry.deleted"))) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      title={`${entry ? t("stock.entry.edit") : t("stock.entry.new")}${stock ? `: ${stock.name}` : ""}`}
      footer={
        <>
          {entry && (
            <Button variant="danger" icon={<Trash2 size={18} aria-hidden />} onClick={remove} className="mr-auto">
              {t("common.delete")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!stock}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <Group label={t("stock.entry.kind")}>
          <Segmented className={`w-full ${tapHeightOptions}`} label={t("stock.entry.kind")} value={kind} onChange={setKind} options={stockEntryKinds.map((k) => ({ value: k, label: t(`stockEntryKind.${k}`) }))} />
          <p className="mt-1.5 text-sm text-muted">{t(`stock.entry.kindHint.${kind}`)}</p>
        </Group>
        <Field label={t("stock.entry.date")} error={form.of("date")}>
          <Input type="date" value={date} onChange={(e) => (form.clear("date"), setDate(e.target.value))} required />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
          <Field label={t("stock.entry.quantity")} error={form.of("quantity")}>
            <Input inputMode="decimal" value={quantity} onChange={(e) => (form.clear("quantity"), setQuantity(e.target.value))} autoComplete="off" autoFocus={!entry} />
          </Field>
          <Field label={t("stock.entry.unit")} error={form.of("unit")}>
            <Select value={unitNow} onChange={(e) => setUnit(e.target.value)} disabled={units.length < 2}>
              {units.map((u) => (
                <option key={u} value={u}>
                  {t(`unit.${u}`)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {expected !== null && (
          <p className="-mt-1 rounded-control bg-surface-2 px-3 py-2 text-sm" aria-live="polite">
            <span className="text-muted">{t("stock.entry.expected", { q: q(expected) })}</span>
            {difference !== null && (
              <span className={difference < 0 ? "ml-2 font-bold text-danger" : difference > 0 ? "ml-2 font-bold text-primary-ink" : "ml-2 font-bold"}>
                {t("stock.entry.difference", { q: `${difference > 0 ? "+" : ""}${q(difference)}` })}
              </span>
            )}
          </p>
        )}
        <Field label={t("stock.entry.note")} error={form.of("note")} action={<DictateButton onText={(text) => setNote((p) => appendText(p, text))} compact />}>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("stock.entry.notePlaceholder")} maxLength={500} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}

/** The quantity below which a product is low; empty for none. */
export function StockMinimumForm({ productId, onClose }: { productId: string; onClose: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const orgApi = useOrgApi();
  const act = useAct();
  const detail = useStockDetail(productId);
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useFormErrors({ minQuantity: t("stock.minimum") });
  const stock = detail.data;
  const shown = value ?? inputNumber(stock?.minQuantity, locale);
  const submit = async () => {
    const typed = shown.trim() ? parseNumber(shown) : null;
    if (shown.trim() && (typed === null || typed < 0)) return form.check({ minQuantity: t("invalid.value") });
    setBusy(true);
    const ok = await act(() => orgApi.put("/stock/:productId/minimum", { productId }, { minQuantity: typed }), t("stock.min.saved"), form);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      title={`${t("stock.min.title")}${stock ? `: ${stock.name}` : ""}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!stock}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <Field label={`${t("stock.minimum")}${stock ? ` (${t(`unit.${stock.unit}`)})` : ""}`} hint={t("stock.min.hint")} error={form.of("minQuantity")}>
        <Input inputMode="decimal" value={shown} onChange={(e) => (form.clear("minQuantity"), setValue(e.target.value))} autoComplete="off" autoFocus />
      </Field>
    </Modal>
  );
}
