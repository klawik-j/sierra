import { Trash2 } from "lucide-react";
import { useState } from "react";
import { costCategories, type CostCategory, type CostDto, type CostBasis } from "@sierra/shared";
import { Button, Field, Input, Modal, Select, Textarea, useConfirm } from "../../core/ui";
import { todayStr } from "../../core/format";
import { useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { currentSeason, seasonChoices, useCrops } from "../fieldwork";
import { amountState, amountValues } from "./amounts";
import { AmountInput, CounterpartyInput, ModeSwitch, TargetPick, targetBody, targetOf, useContactMatch } from "./FormParts";
import { useEconomicsSettings } from "./queries";

export interface CostPreset {
  season?: number;
  fieldId?: string;
  cropId?: string | null;
}

/** A cost that is not a product used on a field: a contract service, fuel, rent, insurance, tax, ... */
export function CostForm({ cost, preset, onClose }: { cost?: CostDto; preset?: CostPreset; onClose: () => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const settings = useEconomicsSettings();
  const contactFor = useContactMatch();
  const [busy, setBusy] = useState(false);
  // Until the user picks, amounts are typed the way the farm counts them (the setting may still be loading).
  const [picked, setMode] = useState<CostBasis | null>(null);
  const mode = picked ?? settings.data?.costBasis ?? "gross";
  const [season, setSeason] = useState(cost?.season ?? preset?.season ?? currentSeason());
  const [target, setTarget] = useState(cost ? targetOf(cost) : preset?.fieldId ? { ...targetOf(null), mode: "field" as const, fieldId: preset.fieldId, cropId: preset.cropId ?? null } : targetOf(null));
  const [amount, setAmount] = useState(amountState(cost, "23"));
  const [f, setF] = useState({ category: (cost?.category ?? "services") as CostCategory, date: cost?.date ?? todayStr(), description: cost?.description ?? "", counterparty: cost?.counterparty ?? "", documentNo: cost?.documentNo ?? "", notes: cost?.notes ?? "" });
  const crops = useCrops({ season });
  const crop = target.mode === "field" ? crops.data?.find((c) => c.id === target.cropId) : undefined;
  const form = useFormErrors({ category: t("economics.category"), date: t("economics.date"), season: t("crops.season"), fieldId: t("economics.field"), crop: t("economics.crop"), cropName: t("economics.crop"), netAmount: t("economics.amount"), grossAmount: t("economics.amount"), description: t("economics.description"), notes: t("economics.notes") });
  const set = (key: keyof typeof f, value: string) => {
    form.clear(key);
    setF((p) => ({ ...p, [key]: value }));
  };

  const submit = async () => {
    const values = amountValues(amount, mode);
    const found: FieldErrors = {};
    if (!values) found.netAmount = t("invalid.number");
    if (target.mode === "field" && !target.fieldId) found.fieldId = t("invalid.required");
    if (target.mode === "crop" && !target.crop) found.crop = t("invalid.required");
    if (!form.check(found) || !values) return;
    const body = { ...f, ...values, ...targetBody(target), season, contactId: f.counterparty.trim() ? contactFor(f.counterparty) : null };
    setBusy(true);
    const result = cost ? await act(() => orgApi.put("/costs/:id", { id: cost.id }, body), t("common.saved"), form) : await act(() => orgApi.post("/costs", body), t("economics.costAdded"), form);
    setBusy(false);
    if (result) onClose();
  };

  const remove = async () => {
    if (!cost) return;
    if (!(await confirm({ title: t("economics.costDeleteTitle"), message: cost.description ?? t(`costKey.${cost.category}`), confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/costs/:id", { id: cost.id }), t("economics.deleted"))) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      title={cost ? t("economics.costEdit") : t("economics.costNew")}
      footer={
        <>
          {cost && (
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
        <Field label={t("economics.category")} error={form.of("category")}>
          <Select value={f.category} onChange={(e) => set("category", e.target.value)}>
            {costCategories.map((c) => (
              <option key={c} value={c}>
                {t(`costKey.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("economics.description")} error={form.of("description")}>
          <Input value={f.description} onChange={(e) => set("description", e.target.value)} placeholder={t("economics.costPlaceholder")} maxLength={300} />
        </Field>
        <Field label={t("economics.date")} error={form.of("date")}>
          <Input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} />
        </Field>
        <Field label={t("crops.season")} hint={crop ? t("economics.seasonOfCrop") : t("economics.seasonHint")} error={form.of("season")}>
          <Select value={crop?.season ?? season} disabled={!!crop} onChange={(e) => setSeason(Number(e.target.value))}>
            {seasonChoices([season]).map((y) => (
              <option key={y} value={y}>
                {t("fieldwork.season", { year: y })}
              </option>
            ))}
          </Select>
        </Field>
        <TargetPick value={target} onChange={setTarget} season={season} keepFieldName={cost?.fieldName} error={form.of("fieldId") ?? form.of("crop") ?? form.of("cropName")} />
        <div className="sm:col-span-2">
          <ModeSwitch mode={mode} onChange={setMode} />
        </div>
        <div className="sm:col-span-2">
          <AmountInput label={t("economics.amount")} state={amount} onChange={setAmount} mode={mode} error={form.of("netAmount") ?? form.of("grossAmount")} />
        </div>
        <CounterpartyInput label={t("economics.seller")} value={f.counterparty} onChange={(v) => set("counterparty", v)} />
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
