import { ClipboardList, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { canEditFieldRecord, treatmentKinds, type TreatmentDto, type TreatmentInput, type TreatmentKind } from "@sierra/shared";
import { appendText, Badge, Button, Chip, DictateButton, Field, Group, Input, Modal, Select, Textarea, useConfirm } from "../../core/ui";
import { useForms } from "../../core/forms";
import { todayStr, useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { useAssets } from "../assets";
import { useFields } from "../fields";
import { useProducts } from "../products";
import { useTickets } from "../tickets";
import { CropPick, suggestedPick, type CropPickValue } from "./CropPick";
import { inputNumber, parseNumber, treatmentIcons } from "./labels";
import { useCrops } from "./queries";
import { lineBody, newLine, TreatmentProducts, type Line } from "./TreatmentProducts";

export interface TreatmentPreset {
  fieldId?: string;
  ticketId?: string;
  date?: string;
  kind?: TreatmentKind;
}

/**
 * Record what was done on a field, quickly on a phone: field, kind, crop, area and the products with their doses.
 * The crop and the area follow the field, the day and the kind until the user picks them.
 */
export function TreatmentForm({ treatment, preset, onClose }: { treatment?: TreatmentDto; preset?: TreatmentPreset; onClose: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const { user, actor, activeMembers } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const forms = useForms();
  const assets = useAssets();
  const land = useFields();
  const products = useProducts();
  const tickets = useTickets();
  const [busy, setBusy] = useState(false);

  const fields = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "field"), [assets.data]);
  const machines = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "machine"), [assets.data]);
  const [fieldId, setFieldId] = useState(treatment?.fieldId ?? preset?.fieldId ?? "");
  const [kind, setKind] = useState<TreatmentKind>(treatment?.kind ?? preset?.kind ?? "spraying");
  const [date, setDate] = useState(treatment?.date ?? preset?.date ?? todayStr());
  const [pick, setPick] = useState<CropPickValue | null>(treatment ? { cropId: treatment.cropId, season: treatment.season } : null);
  const [area, setArea] = useState<string | null>(treatment ? inputNumber(treatment.areaHa, locale) : null);
  const [lines, setLines] = useState<Line[]>(() =>
    (treatment?.products ?? []).map((p) => newLine(p.productId, { dose: inputNumber(p.dose, locale), quantity: inputNumber(p.quantity, locale), from: "stored", stored: { dose: p.dose, quantity: p.quantity } })),
  );
  const [machineIds, setMachineIds] = useState<string[]>(treatment?.machineIds ?? []);
  const [performedBy, setPerformedBy] = useState(treatment?.performedBy ?? user.id);
  const [f, setF] = useState({
    startTime: treatment?.startTime ?? "",
    reason: treatment?.reason ?? "",
    bbch: treatment?.bbch?.toString() ?? "",
    water: inputNumber(treatment?.waterLPerHa, locale),
    notes: treatment?.notes ?? "",
  });
  const ticketId = treatment?.ticketId ?? preset?.ticketId ?? null;
  const ticket = (tickets.data ?? []).find((x) => x.id === ticketId);

  const cropsQuery = useCrops({ fieldId: fieldId || undefined });
  const crops = cropsQuery.data ?? [];
  // The crop suggestion needs the field's crops; saving before they arrive would file the record under no crop.
  const cropsLoading = !!fieldId && cropsQuery.isPending;
  const fieldCrops = fieldId ? crops : [];
  const fieldArea = land.data?.find((l) => l.assetId === fieldId)?.areaHa ?? null;
  const cropPick = pick ?? suggestedPick(fieldCrops, date, kind);
  const crop = fieldCrops.find((c) => c.id === cropPick.cropId);
  const defaultArea = crop?.areaHa ?? fieldArea;
  const areaText = area ?? inputNumber(defaultArea, locale);
  const areaHa = parseNumber(areaText);
  // A new area changes the totals: recorded lines follow their dose from then on.
  const setAreaText = (text: string | null) => {
    setArea(text);
    setLines((all) => all.map((l) => (l.from === "stored" ? { ...l, from: "dose" } : l)));
  };
  const spraying = kind === "spraying";

  const form = useFormErrors({
    fieldId: t("treatment.field"),
    date: t("treatment.date"),
    areaHa: t("treatment.area"),
    products: t("treatment.products"),
    startTime: t("treatment.startTime"),
    reason: t("treatment.reason"),
    bbch: t("treatment.bbch"),
    waterLPerHa: t("treatment.water"),
    notes: t("treatment.notes"),
  });
  const text = (key: keyof typeof f) => ({
    value: f[key],
    onChange: (e: { target: { value: string } }) => {
      form.clear(key === "water" ? "waterLPerHa" : key);
      setF((p) => ({ ...p, [key]: e.target.value }));
    },
  });

  const submit = async () => {
    const found: FieldErrors = {};
    if (!fieldId) found.fieldId = t("invalid.required");
    if (!date) found.date = t("invalid.required");
    if (areaHa === null || areaHa <= 0) found.areaHa = t("invalid.area");
    const bbch = parseNumber(f.bbch);
    if (spraying && f.bbch.trim() && (bbch === null || !Number.isInteger(bbch) || bbch < 0 || bbch > 99)) found.bbch = t("invalid.value");
    const water = parseNumber(f.water);
    if (spraying && f.water.trim() && (water === null || water <= 0)) found.waterLPerHa = t("invalid.number");
    const sent = lines.map(lineBody);
    if (sent.some((l) => (l.dose ?? l.quantity ?? 0) <= 0)) found.products = t("invalid.number");
    if (!form.check(found)) return;
    const body: TreatmentInput = {
      fieldId,
      cropId: cropPick.cropId,
      season: cropPick.season,
      kind,
      date,
      startTime: spraying ? f.startTime || null : null,
      areaHa: areaHa!,
      ticketId,
      machineIds,
      performedBy,
      reason: spraying ? f.reason : null,
      bbch: spraying ? bbch : null,
      waterLPerHa: spraying ? water : null,
      notes: f.notes,
      products: sent,
    };
    setBusy(true);
    const result = treatment ? await act(() => orgApi.put("/treatments/:id", { id: treatment.id }, body), t("treatment.saved"), form) : await act(() => orgApi.post("/treatments", body), t("treatment.saved"), form);
    setBusy(false);
    if (!result) return;
    onClose();
    // A harvest is usually followed by what it gave.
    if (!treatment && kind === "harvest") forms.open({ kind: "yield", preset: { fieldId, cropId: cropPick.cropId, season: cropPick.season, date, areaHa: areaHa!, ticketId } });
  };

  const remove = async () => {
    if (!treatment) return;
    if (!(await confirm({ title: t("treatment.deleteTitle"), message: t("treatment.deleteText", { kind: t(`treatmentKind.${treatment.kind}`), date: fmt.day(treatment.date) }), confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/treatments/:id", { id: treatment.id }), t("treatment.deleted"))) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      title={treatment ? t("treatment.edit") : t("treatment.new")}
      footer={
        <>
          {treatment && canEditFieldRecord(actor, treatment.createdBy) && (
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
        {ticket && (
          <div className="sm:col-span-2">
            <Badge tone="info" icon={<ClipboardList size={13} aria-hidden />}>
              {t("treatment.ticket", { key: ticket.key })}
            </Badge>
            <span className="ml-2 text-sm text-muted">{ticket.title}</span>
          </div>
        )}
        <Group label={t("treatment.kind")} className="sm:col-span-2">
          <div role="radiogroup" aria-label={t("treatment.kind")} className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {treatmentKinds.map((k) => {
              const Icon = treatmentIcons[k];
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-control border px-1 text-xs font-bold transition-colors duration-150 ${kind === k ? "border-primary bg-primary-soft text-primary-ink" : "border-line bg-surface text-muted hover:text-fg"}`}
                >
                  <Icon size={20} aria-hidden />
                  {t(`treatmentKind.${k}`)}
                </button>
              );
            })}
          </div>
        </Group>
        <Field label={t("treatment.field")} error={form.of("fieldId")}>
          <Select
            value={fieldId}
            onChange={(e) => {
              form.clear("fieldId");
              setFieldId(e.target.value);
              setPick(null);
              setAreaText(null);
            }}
          >
            <option value="">—</option>
            {fields.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            {treatment && !fields.some((a) => a.id === treatment.fieldId) && <option value={treatment.fieldId}>{treatment.fieldName}</option>}
          </Select>
        </Field>
        <Field label={t("treatment.date")} error={form.of("date")}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <CropPick
          crops={fieldCrops}
          date={date}
          value={cropPick}
          onChange={(v) => {
            setPick(v);
            setAreaText(null);
          }}
        />
        <Field label={t("treatment.area")} hint={defaultArea ? t("treatment.areaHint", { area: fmt.ha(defaultArea) }) : undefined} error={form.of("areaHa")}>
          <Input
            inputMode="decimal"
            value={areaText}
            onChange={(e) => {
              form.clear("areaHa");
              setAreaText(e.target.value);
            }}
          />
        </Field>
        <div className="sm:col-span-2">
          <TreatmentProducts lines={lines} onChange={(next) => {
              form.clear("products");
              setLines(next);
            }} areaHa={areaHa} kind={kind} products={products.data ?? []} error={form.of("products")} />
        </div>
        {spraying && (
          <fieldset className="grid grid-cols-1 gap-4 rounded-card border border-line p-3.5 sm:col-span-2 sm:grid-cols-3">
            <legend className="px-1 text-sm font-bold">{t("treatment.sprayRecord")}</legend>
            <Field label={t("treatment.reason")} hint={t("treatment.reasonHint")} className="sm:col-span-3" error={form.of("reason")} action={<DictateButton compact onText={(x) => setF((p) => ({ ...p, reason: appendText(p.reason, x) }))} />}>
              <Input {...text("reason")} maxLength={300} />
            </Field>
            <Field label={t("treatment.startTime")} error={form.of("startTime")}>
              <Input type="time" {...text("startTime")} />
            </Field>
            <Field label={t("treatment.bbch")} error={form.of("bbch")}>
              <Input inputMode="numeric" maxLength={2} {...text("bbch")} />
            </Field>
            <Field label={t("treatment.water")} error={form.of("waterLPerHa")}>
              <Input inputMode="decimal" {...text("water")} />
            </Field>
          </fieldset>
        )}
        {machines.length > 0 && (
          <Group label={t("treatment.machines")} className="sm:col-span-2">
            <div className="flex flex-wrap gap-1.5">
              {machines.map((m) => (
                <Chip key={m.id} active={machineIds.includes(m.id)} onClick={() => setMachineIds((ids) => (ids.includes(m.id) ? ids.filter((x) => x !== m.id) : [...ids, m.id]))} className="min-h-10 max-lg:min-h-tap">
                  {m.name}
                </Chip>
              ))}
            </div>
          </Group>
        )}
        <Field label={t("treatment.performedBy")}>
          <Select value={performedBy} onChange={(e) => setPerformedBy(e.target.value)}>
            {activeMembers.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("treatment.notes")} className="sm:col-span-2" error={form.of("notes")} action={<DictateButton onText={(x) => setF((p) => ({ ...p, notes: appendText(p.notes, x) }))} />}>
          <Textarea {...text("notes")} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}
