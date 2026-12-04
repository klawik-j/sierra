import { Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { fieldAreaIn, canEditFieldRecord, yieldOutputs, yieldUnits, type YieldDto, type YieldOutput, type YieldUnit } from "@sierra/shared";
import { Button, Field, Input, Modal, Segmented, Select, Textarea, useConfirm, tapHeightOptions } from "../../core/ui";
import { todayStr, useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { useAssets } from "../assets";
import { useFields } from "../fields";
import { CropPick, suggestedPick, type CropPickValue } from "./CropPick";
import { inputNumber, parseNumber } from "./labels";
import { useCrops } from "./queries";

export interface YieldPreset {
  fieldId?: string;
  cropId?: string | null;
  season?: number;
  date?: string;
  areaHa?: number;
  ticketId?: string | null;
}

/** Record what a field gave: in total or per hectare, in tonnes, decitonnes, kilograms or pieces (bales). */
export function YieldForm({ record, preset, onClose }: { record?: YieldDto; preset?: YieldPreset; onClose: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const { actor } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const assets = useAssets();
  const land = useFields();
  const [busy, setBusy] = useState(false);
  const fields = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "field"), [assets.data]);
  const [fieldId, setFieldId] = useState(record?.fieldId ?? preset?.fieldId ?? "");
  const [date, setDate] = useState(record?.date ?? preset?.date ?? todayStr());
  const [pick, setPick] = useState<CropPickValue | null>(record ? { cropId: record.cropId, season: record.season } : preset?.season && preset.cropId !== undefined ? { cropId: preset.cropId, season: preset.season } : null);
  const [area, setArea] = useState<string | null>(record ? inputNumber(record.areaHa, locale) : preset?.areaHa ? inputNumber(preset.areaHa, locale) : null);
  const [perHa, setPerHa] = useState(false);
  const [f, setF] = useState({
    quantity: inputNumber(record?.quantity, locale),
    unit: (record?.unit ?? "t") as YieldUnit,
    output: (record?.output ?? "main") as YieldOutput,
    moisture: inputNumber(record?.moisturePct, locale),
    notes: record?.notes ?? "",
  });

  const cropsQuery = useCrops({ fieldId: fieldId || undefined });
  const crops = cropsQuery.data ?? [];
  // The crop suggestion needs the field's crops; saving before they arrive would file the record under no crop.
  const cropsLoading = !!fieldId && cropsQuery.isPending;
  const fieldCrops = fieldId ? crops : [];
  const cropPick = pick ?? suggestedPick(fieldCrops, date, "harvest");
  const crop = fieldCrops.find((c) => c.id === cropPick.cropId);
  const fieldLand = land.data?.find((l) => l.assetId === fieldId);
  const defaultArea = crop?.areaHa ?? (fieldLand ? fieldAreaIn(fieldLand, cropPick.season) : null);
  const areaText = area ?? inputNumber(defaultArea, locale);
  const areaHa = parseNumber(areaText);
  const amount = parseNumber(f.quantity);
  const total = amount !== null && perHa ? (areaHa ? amount * areaHa : null) : amount;

  const form = useFormErrors({ fieldId: t("treatment.field"), date: t("yield.date"), areaHa: t("yield.area"), quantity: t("yield.quantity"), moisturePct: t("yield.moisture"), notes: t("yield.notes") });
  const bind = (key: keyof typeof f) => ({
    value: f[key],
    onChange: (e: { target: { value: string } }) => {
      form.clear(key === "moisture" ? "moisturePct" : key);
      setF((p) => ({ ...p, [key]: e.target.value }));
    },
  });

  const submit = async () => {
    const found: FieldErrors = {};
    if (!fieldId) found.fieldId = t("invalid.required");
    if (areaHa === null || areaHa <= 0) found.areaHa = t("invalid.area");
    if (amount === null || amount <= 0) found.quantity = t("invalid.number");
    const moisture = parseNumber(f.moisture);
    if (f.moisture.trim() && (moisture === null || moisture < 0 || moisture > 100)) found.moisturePct = t("invalid.number");
    if (!form.check(found) || total === null) return;
    const body = { fieldId, cropId: cropPick.cropId, season: cropPick.season, date: date || null, areaHa: areaHa!, quantity: Math.round(total * 1e6) / 1e6, unit: f.unit, output: f.output, moisturePct: moisture, ticketId: record?.ticketId ?? preset?.ticketId ?? null, notes: f.notes };
    setBusy(true);
    const result = record ? await act(() => orgApi.put("/yields/:id", { id: record.id }, body), t("yield.saved"), form) : await act(() => orgApi.post("/yields", body), t("yield.saved"), form);
    setBusy(false);
    if (result) onClose();
  };

  const remove = async () => {
    if (!record) return;
    if (!(await confirm({ title: t("yield.deleteTitle"), message: `${fmt.number(record.quantity)} ${t(`yieldUnit.${record.unit}`)} · ${record.fieldName}`, confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/yields/:id", { id: record.id }), t("yield.deleted"))) onClose();
  };

  const unit = t(`yieldUnit.${f.unit}`);
  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      title={record ? t("yield.edit") : t("yield.new")}
      footer={
        <>
          {record && canEditFieldRecord(actor, record.createdBy) && (
            <Button variant="danger" className="mr-auto" icon={<Trash2 size={17} aria-hidden />} onClick={remove}>
              {t("common.delete")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy || cropsLoading}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t("treatment.field")} error={form.of("fieldId")}>
          <Select
            value={fieldId}
            onChange={(e) => {
              form.clear("fieldId");
              setFieldId(e.target.value);
              setPick(null);
              setArea(null);
            }}
          >
            <option value="">—</option>
            {fields.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            {record && !fields.some((a) => a.id === record.fieldId) && <option value={record.fieldId}>{record.fieldName}</option>}
          </Select>
        </Field>
        <Field label={t("yield.date")} error={form.of("date")}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <CropPick
          crops={fieldCrops}
          date={date || todayStr()}
          value={cropPick}
          onChange={(v) => {
            setPick(v);
            setArea(null);
          }}
        />
        <Field label={t("yield.area")} error={form.of("areaHa")}>
          <Input
            inputMode="decimal"
            value={areaText}
            onChange={(e) => {
              form.clear("areaHa");
              setArea(e.target.value);
            }}
          />
        </Field>
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-semibold">{t("yield.output")}</p>
          <Segmented label={t("yield.output")} value={f.output} onChange={(output) => setF((p) => ({ ...p, output }))} options={yieldOutputs.map((o) => ({ value: o, label: t(`yieldOutput.${o}`) }))} className={`flex ${tapHeightOptions}`} />
        </div>
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-semibold">{t("yield.entry")}</p>
          <Segmented
            label={t("yield.entry")}
            value={perHa ? "perHa" : "total"}
            onChange={(v) => setPerHa(v === "perHa")}
            options={[
              { value: "total", label: t("yield.entry.total") },
              { value: "perHa", label: t("yield.entry.perHa") },
            ]}
            className={`flex ${tapHeightOptions}`}
          />
        </div>
        <Field
          label={perHa ? `${t("yield.quantityPerHa")} (${unit}/ha)` : `${t("yield.quantity")} (${unit})`}
          hint={total !== null && areaHa ? (perHa ? t("yield.totalIs", { value: `${fmt.number(Math.round(total * 100) / 100)} ${unit}` }) : t("yield.perHa", { value: `${fmt.number(Math.round((total / areaHa) * 100) / 100)} ${unit}` })) : undefined}
          error={form.of("quantity")}
        >
          <Input inputMode="decimal" {...bind("quantity")} />
        </Field>
        <Field label={t("yield.unit")}>
          <Select {...bind("unit")}>
            {yieldUnits.map((u) => (
              <option key={u} value={u}>
                {t(`yieldUnit.${u}`)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("yield.moisture")} error={form.of("moisturePct")}>
          <Input inputMode="decimal" {...bind("moisture")} />
        </Field>
        <Field label={t("yield.notes")} className="sm:col-span-2" error={form.of("notes")}>
          <Textarea {...bind("notes")} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}
