import { Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { productUnits, sameUnitKind, type ProductUnit, type PurchaseDto, type CostBasis } from "@sierra/shared";
import { Button, Field, IconButton, Input, Modal, Select, Textarea, useConfirm } from "../../core/ui";
import { todayStr } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { inputNumber, parseNumber } from "../fieldwork";
import { ProductForm, useProducts } from "../products";
import { amountState, amountValues, type AmountState } from "./amounts";
import { AmountInput, CounterpartyInput, ModeSwitch, useContactMatch } from "./FormParts";
import { useMoney } from "./labels";
import { useEconomicsSettings } from "./queries";

interface Line {
  key: number;
  productId: string;
  description: string;
  quantity: string;
  unit: ProductUnit | "";
  amount: AmountState;
}

let nextKey = 1;

/** A purchase document typed in by hand: seller, date, number, and one line per product with its quantity and amount. */
export function PurchaseForm({ purchase, productId, onClose }: { purchase?: PurchaseDto; productId?: string; onClose: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const money = useMoney();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const settings = useEconomicsSettings();
  const products = useProducts();
  const contactFor = useContactMatch();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<number | null>(null);
  // Until the user picks, amounts are typed the way the farm counts them (the setting may still be loading).
  const [picked, setMode] = useState<CostBasis | null>(null);
  const mode = picked ?? settings.data?.costBasis ?? "gross";
  const [f, setF] = useState({ date: purchase?.date ?? todayStr(), counterparty: purchase?.counterparty ?? "", documentNo: purchase?.documentNo ?? "", notes: purchase?.notes ?? "" });
  const blank = (id = ""): Line => ({ key: nextKey++, productId: id, description: "", quantity: "", unit: products.data?.find((p) => p.id === id)?.unit ?? "", amount: amountState(null, "8") });
  const [lines, setLines] = useState<Line[]>(() =>
    purchase
      ? purchase.lines.map((l) => ({ key: nextKey++, productId: l.productId ?? "", description: l.description ?? "", quantity: inputNumber(l.quantity, locale), unit: l.unit, amount: amountState(l) }))
      : [blank(productId)],
  );
  const form = useFormErrors({ date: t("economics.date"), counterparty: t("economics.seller"), documentNo: t("economics.documentNo"), notes: t("economics.notes"), lines: t("economics.lines") });
  const [lineErrors, setLineErrors] = useState<Record<number, Record<string, string>>>({});
  const kept = new Set(purchase?.lines.map((l) => l.productId));
  const offered = (products.data ?? []).filter((p) => !p.archived || kept.has(p.id));
  const update = (key: number, patch: Partial<Line>) => {
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setLineErrors((e) => ({ ...e, [key]: {} }));
  };

  const submit = async () => {
    const errors: Record<number, Record<string, string>> = {};
    const body = lines.map((l) => {
      const e: Record<string, string> = {};
      const quantity = parseNumber(l.quantity);
      const values = amountValues(l.amount, mode);
      if (!l.productId) e.productId = t("invalid.required");
      if (quantity === null || quantity <= 0) e.quantity = t("invalid.number");
      if (!values) e.amount = t("invalid.number");
      errors[l.key] = e;
      const unit = l.unit || products.data?.find((p) => p.id === l.productId)?.unit;
      if (!unit) e.productId = t("invalid.required");
      return { productId: l.productId, description: l.description, quantity: quantity ?? 0, unit: (unit ?? "kg") as ProductUnit, ...(values ?? { netAmount: 0, grossAmount: 0, vatRate: null }) };
    });
    setLineErrors(errors);
    const found: FieldErrors = {};
    if (!lines.length) found.lines = t("invalid.required");
    if (!form.check(found) || Object.values(errors).some((e) => Object.keys(e).length)) return;
    const payload = { ...f, contactId: f.counterparty.trim() ? contactFor(f.counterparty) : null, lines: body };
    setBusy(true);
    const result = purchase ? await act(() => orgApi.put("/purchases/:id", { id: purchase.id }, payload), t("common.saved"), form) : await act(() => orgApi.post("/purchases", payload), t("economics.purchaseAdded"), form);
    setBusy(false);
    if (result) onClose();
  };

  const remove = async () => {
    if (!purchase) return;
    if (!(await confirm({ title: t("economics.purchaseDeleteTitle"), message: t("economics.purchaseDeleteText"), confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/purchases/:id", { id: purchase.id }), t("economics.deleted"))) onClose();
  };

  return (
    <>
      <Modal
        open
        size="lg"
        onClose={onClose}
        onSubmit={submit}
        title={purchase ? t("economics.purchaseEdit") : t("economics.purchaseNew")}
        footer={
          <>
            {purchase && (
              <Button variant="danger" className="mr-auto" icon={<Trash2 size={17} aria-hidden />} onClick={remove}>
                {t("common.delete")}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" variant="primary" busy={busy}>
              {t("common.save")}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("economics.date")} error={form.of("date")}>
            <Input type="date" value={f.date} onChange={(e) => setF((p) => ({ ...p, date: e.target.value }))} />
          </Field>
          <CounterpartyInput label={t("economics.seller")} value={f.counterparty} onChange={(v) => setF((p) => ({ ...p, counterparty: v }))} />
          <Field label={t("economics.documentNo")} error={form.of("documentNo")}>
            <Input value={f.documentNo} onChange={(e) => setF((p) => ({ ...p, documentNo: e.target.value }))} maxLength={80} placeholder={t("economics.documentNoPlaceholder")} />
          </Field>
          <div className="flex items-end">
            <ModeSwitch mode={mode} onChange={setMode} />
          </div>
          <div className="grid gap-3 sm:col-span-2">
            {lines.map((l, i) => {
              const product = products.data?.find((p) => p.id === l.productId);
              const e = lineErrors[l.key] ?? {};
              const quantity = parseNumber(l.quantity);
              const values = amountValues(l.amount, mode);
              const units = product ? productUnits.filter((u) => sameUnitKind(u, product.unit)) : [];
              const unit = l.unit || product?.unit || "";
              return (
                <fieldset key={l.key} className="grid grid-cols-2 gap-3 rounded-card border border-line bg-surface-2 p-3">
                  <legend className="sr-only">{t("economics.line", { n: i + 1 })}</legend>
                  <Field
                    label={t("economics.product")}
                    className="col-span-2"
                    error={e.productId}
                    action={
                      lines.length > 1 && (
                        <IconButton label={t("economics.removeLine")} onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}>
                          <X size={18} aria-hidden />
                        </IconButton>
                      )
                    }
                  >
                    <Select
                      value={l.productId}
                      onChange={(ev) => {
                        if (ev.target.value === "+") return setAdding(l.key);
                        update(l.key, { productId: ev.target.value, unit: products.data?.find((p) => p.id === ev.target.value)?.unit ?? "" });
                      }}
                    >
                      <option value="">—</option>
                      {offered.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                      <option value="+">{t("economics.newProduct")}</option>
                    </Select>
                  </Field>
                  <Field label={t("economics.quantity")} error={e.quantity}>
                    <Input inputMode="decimal" value={l.quantity} onChange={(ev) => update(l.key, { quantity: ev.target.value })} />
                  </Field>
                  <Field label={t("economics.unit")} hint={product && unit && unit !== product.unit ? t("economics.unitConverts", { unit: t(`unit.${product.unit}`) }) : undefined}>
                    <Select value={unit} onChange={(ev) => update(l.key, { unit: ev.target.value as ProductUnit })} disabled={!product}>
                      {!product && <option value="">—</option>}
                      {units.map((u) => (
                        <option key={u} value={u}>
                          {t(`unit.${u}`)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div className="col-span-2">
                    <AmountInput label={t("economics.lineAmount")} state={l.amount} onChange={(amount) => update(l.key, { amount })} mode={mode} error={e.amount} />
                    {values && quantity && unit ? <p className="mt-1 text-sm text-muted">{t("economics.pricePerIs", { value: money.unitPrice(mode === "net" ? values.netAmount : values.grossAmount, quantity), unit: t(`unit.${unit}`) })}</p> : null}
                  </div>
                  <Field label={t("economics.lineDescription")} className="col-span-2">
                    <Input value={l.description} onChange={(ev) => update(l.key, { description: ev.target.value })} maxLength={300} placeholder={t("economics.lineDescriptionPlaceholder")} />
                  </Field>
                </fieldset>
              );
            })}
            <div>
              <Button icon={<Plus size={17} aria-hidden />} onClick={() => setLines((all) => [...all, blank()])}>
                {t("economics.addLine")}
              </Button>
            </div>
          </div>
          <Field label={t("economics.notes")} className="sm:col-span-2" error={form.of("notes")}>
            <Textarea value={f.notes} onChange={(e) => setF((p) => ({ ...p, notes: e.target.value }))} rows={2} />
          </Field>
        </div>
      </Modal>
      {adding !== null && <ProductForm onTop onClose={() => setAdding(null)} onSaved={(id) => setLines((all) => all.map((l) => (l.key === adding ? { ...l, productId: id, unit: "" } : l)))} />}
    </>
  );
}
