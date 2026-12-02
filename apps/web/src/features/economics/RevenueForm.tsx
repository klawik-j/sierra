import { Trash2 } from "lucide-react";
import { useState } from "react";
import { harvestRevenueKinds, parseMoney, revenueKinds, scaled, share, yieldOutputs, yieldUnits, type CropCode, type RevenueDto, type RevenueKind, type YieldOutput, type YieldUnit, type CostBasis } from "@sierra/shared";
import { Button, Field, Input, Modal, Segmented, Select, Textarea, useConfirm, tapHeightOptions } from "../../core/ui";
import { todayStr } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { currentSeason, inputNumber, parseNumber, seasonChoices, useCrops } from "../fieldwork";
import { amountState, amountValues, inputMoney, typed, type AmountState } from "./amounts";
import { AmountInput, CounterpartyInput, ModeSwitch, TargetPick, targetBody, targetOf, useContactMatch } from "./FormParts";
import { useMoney } from "./labels";
import { useEconomicsSettings } from "./queries";

export interface RevenuePreset {
  kind?: RevenueKind;
  season?: number;
  crop?: CropCode;
  cropName?: string | null;
  output?: YieldOutput;
}

/** A sale of the harvest, harvest kept and valued, a subsidy, or other income. */
export function RevenueForm({ revenue, preset, onClose }: { revenue?: RevenueDto; preset?: RevenuePreset; onClose: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const money = useMoney();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const settings = useEconomicsSettings();
  const contactFor = useContactMatch();
  const [busy, setBusy] = useState(false);
  const basis = settings.data?.costBasis ?? "gross";
  const [picked, setMode] = useState<CostBasis | null>(null);
  const mode = picked ?? basis;
  const [kind, setKind] = useState<RevenueKind>(revenue?.kind ?? preset?.kind ?? "sale");
  const [season, setSeason] = useState(revenue?.season ?? preset?.season ?? currentSeason());
  const [target, setTarget] = useState(revenue ? targetOf(revenue) : preset?.crop ? { ...targetOf(null), mode: "crop" as const, crop: preset.crop, cropName: preset.cropName ?? null } : targetOf(null));
  const harvest = harvestRevenueKinds.includes(kind);
  // A flat-rate farmer's sale carries the 7% flat-rate refund; subsidies and other income carry no VAT.
  const defaultVat = (k: RevenueKind) => (harvestRevenueKinds.includes(k) && basis === "gross" ? "7rr" : "");
  const [amount, setAmount] = useState<AmountState>(amountState(revenue, defaultVat(kind)));
  const [perUnit, setPerUnit] = useState(false);
  const [f, setF] = useState({
    date: revenue?.date ?? todayStr(),
    description: revenue?.description ?? "",
    output: (revenue?.output ?? preset?.output ?? "main") as YieldOutput,
    quantity: inputNumber(revenue?.quantity, locale),
    unit: (revenue?.unit ?? "t") as YieldUnit,
    counterparty: revenue?.counterparty ?? "",
    documentNo: revenue?.documentNo ?? "",
    notes: revenue?.notes ?? "",
  });
  const crops = useCrops({ season });
  const crop = target.mode === "field" ? crops.data?.find((c) => c.id === target.cropId) : undefined;
  const form = useFormErrors({ date: t("economics.date"), season: t("crops.season"), fieldId: t("economics.field"), crop: t("economics.crop"), cropName: t("economics.crop"), quantity: t("economics.quantity"), unit: t("yield.unit"), netAmount: t("economics.amount"), grossAmount: t("economics.amount"), description: t("economics.description"), notes: t("economics.notes") });
  const set = (key: keyof typeof f, value: string) => {
    form.clear(key);
    setF((p) => ({ ...p, [key]: value }));
  };
  const quantity = parseNumber(f.quantity);
  const pricing = harvest && perUnit;

  /** Per unit, the typed price times the quantity becomes the typed total. */
  const totalState = (): AmountState | null => {
    if (!pricing) return amount;
    const price = parseMoney(amount.text);
    if (price === null || quantity === null || quantity <= 0) return null;
    return typed(amount, inputMoney(share(price, scaled(quantity), scaled(1)), locale));
  };
  const total = totalState();
  const values = total ? amountValues(total, mode) : null;

  const submit = async () => {
    const found: FieldErrors = {};
    if (!values) found.netAmount = t("invalid.number");
    if (harvest && (quantity === null || quantity <= 0)) found.quantity = t("invalid.number");
    if (target.mode === "field" && !target.fieldId) found.fieldId = t("invalid.required");
    if ((harvest || target.mode === "crop") && !target.crop) found.crop = t("invalid.required");
    if (!form.check(found) || !values) return;
    const body = {
      kind,
      season,
      date: f.date,
      description: f.description,
      counterparty: f.counterparty,
      contactId: f.counterparty.trim() ? contactFor(f.counterparty) : null,
      documentNo: f.documentNo,
      notes: f.notes,
      ...values,
      ...targetBody(harvest ? { ...target, mode: "crop" } : target),
      output: harvest ? f.output : null,
      quantity: harvest ? quantity : null,
      unit: harvest ? f.unit : null,
    };
    setBusy(true);
    const result = revenue ? await act(() => orgApi.put("/revenues/:id", { id: revenue.id }, body), t("common.saved"), form) : await act(() => orgApi.post("/revenues", body), t("economics.revenueAdded"), form);
    setBusy(false);
    if (result) onClose();
  };

  const remove = async () => {
    if (!revenue) return;
    if (!(await confirm({ title: t("economics.revenueDeleteTitle"), message: revenue.description ?? t(`revenueKind.${revenue.kind}`), confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/revenues/:id", { id: revenue.id }), t("economics.deleted"))) onClose();
  };

  const unit = t(`yieldUnit.${f.unit}`);
  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      title={revenue ? t("economics.revenueEdit") : t("economics.revenueNew")}
      footer={
        <>
          {revenue && (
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
        <div className="sm:col-span-2">
          <Segmented label={t("economics.revenueKind")} value={kind} onChange={(k) => {
              setKind(k);
              // A new entry's VAT rate follows its kind, so a subsidy never gets the sale's 7% RR.
              if (!revenue) setAmount((a) => ({ ...a, vatRate: defaultVat(k) }));
            }} options={revenueKinds.map((k) => ({ value: k, label: t(`revenueKind.${k}`) }))} className={`flex ${tapHeightOptions}`} />
          <p className="mt-1.5 text-sm text-muted">{t(`revenueKind.${kind}.hint`)}</p>
        </div>
        <Field label={t("economics.date")} error={form.of("date")}>
          <Input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
        </Field>
        <Field label={t("crops.season")} hint={crop ? t("economics.seasonOfCrop") : t(harvest ? "economics.seasonOfHarvest" : "economics.seasonHint")} error={form.of("season")}>
          <Select value={crop?.season ?? season} disabled={!!crop} onChange={(e) => setSeason(Number(e.target.value))}>
            {seasonChoices([season]).map((y) => (
              <option key={y} value={y}>
                {t("fieldwork.season", { year: y })}
              </option>
            ))}
          </Select>
        </Field>
        <TargetPick value={harvest ? { ...target, mode: "crop" } : target} onChange={setTarget} season={season} modes={harvest ? ["crop"] : undefined} keepFieldName={revenue?.fieldName} error={form.of("fieldId") ?? form.of("crop") ?? form.of("cropName")} />
        {harvest && (
          <>
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-sm font-semibold">{t("economics.output")}</p>
              <Segmented label={t("economics.output")} value={f.output} onChange={(output) => setF((p) => ({ ...p, output }))} options={yieldOutputs.map((o) => ({ value: o, label: t(`yieldOutput.${o}`) }))} className={`flex ${tapHeightOptions}`} />
            </div>
            <Field label={t("economics.quantity")} error={form.of("quantity")}>
              <Input inputMode="decimal" value={f.quantity} onChange={(e) => set("quantity", e.target.value)} />
            </Field>
            <Field label={t("yield.unit")} error={form.of("unit")}>
              <Select value={f.unit} onChange={(e) => set("unit", e.target.value)}>
                {yieldUnits.map((u) => (
                  <option key={u} value={u}>
                    {t(`yieldUnit.${u}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        )}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <ModeSwitch mode={mode} onChange={setMode} />
          {harvest && (
            <Segmented
              className={tapHeightOptions}
              label={t("economics.priceEntry")}
              value={perUnit ? "unit" : "total"}
              onChange={(v) => {
                setPerUnit(v === "unit");
                setAmount(amountState(null, amount.vatRate));
              }}
              options={[
                { value: "total", label: t("economics.entryTotal") },
                { value: "unit", label: t("economics.entryPerUnit", { unit }) },
              ]}
            />
          )}
        </div>
        <div className="sm:col-span-2">
          <AmountInput label={pricing ? t("economics.pricePer", { unit }) : t("economics.amount")} state={amount} onChange={setAmount} mode={mode} error={form.of("netAmount") ?? form.of("grossAmount")} />
          {pricing && values && <p className="mt-1.5 text-sm font-semibold">{t("economics.totalIs", { value: money.zl(mode === "net" ? values.netAmount : values.grossAmount) })}</p>}
          {!pricing && harvest && values && quantity && <p className="mt-1.5 text-sm text-muted">{t("economics.pricePerIs", { value: money.unitPrice(mode === "net" ? values.netAmount : values.grossAmount, quantity), unit })}</p>}
        </div>
        <Field label={t("economics.description")} error={form.of("description")}>
          <Input value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={300} />
        </Field>
        <CounterpartyInput label={harvest ? t("economics.buyer") : t("economics.payer")} value={f.counterparty} onChange={(v) => set("counterparty", v)} />
        <Field label={t("economics.documentNo")}>
          <Input value={f.documentNo} onChange={(e) => set("documentNo", e.target.value)} maxLength={80} />
        </Field>
        <Field label={t("economics.notes")} className="sm:col-span-2" error={form.of("notes")}>
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}
