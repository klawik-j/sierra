import { CheckCircle2, ClipboardList, Copy, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { canCompleteTreatment, canEditFieldRecord, canPlanTreatment, type TreatmentBatchInput, type TreatmentDto, type TreatmentInput, type TreatmentKind, type TreatmentStatus } from "@sierra/shared";
import { appendText, Badge, Button, Chip, DictateButton, Field, Group, Input, Modal, Segmented, Select, tapHeightOptions, Textarea, useConfirm } from "../../core/ui";
import { useForms, type TreatmentPreset } from "../../core/forms";
import { todayStr, useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { useAssets } from "../assets";
import { useFields } from "../fields";
import { useProducts } from "../products";
import { useTickets } from "../tickets";
import { CopyTreatment } from "./CopyTreatment";
import { FieldPicker } from "./FieldPicker";
import { inputNumber, parseNumber } from "./labels";
import { sameDoses, splitLine } from "./plan";
import { useCrops } from "./queries";
import { lineBody, newLine, TreatmentProducts, type Line } from "./TreatmentProducts";
import { KindPicker, MultiTargets, newTarget, resolveTargets, SingleTarget, TreatmentTotals, type Target } from "./TreatmentTargets";

/** Lines of a copy or a group: the first record's products by dose, so the amounts follow each field's area. */
const sharedLines = (items: TreatmentDto[], locale: string) => (items[0]?.products ?? []).map((p) => newLine(p.productId, { dose: inputNumber(p.dose, locale) }));
const unstore = (lines: Line[]) => lines.map((l) => (l.from === "stored" ? { ...l, from: "dose" as const } : l));

/**
 * Record what was done, or plan what is to be done, on one field or many: kind, day, the fields with their crops and
 * areas, and the products with their doses. One field is as quick as ever; several are picked on the map or by crop and
 * saved as a record per field (the plant protection record and the economics are per field), grouped.
 */
export function TreatmentForm({ treatment, group, preset, onClose }: { treatment?: TreatmentDto; group?: TreatmentDto[]; preset?: TreatmentPreset; onClose: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const { user, actor, activeMembers, can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const forms = useForms();
  const assets = useAssets();
  const land = useFields();
  const products = useProducts();
  const tickets = useTickets();
  const cropsQuery = useCrops();
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false);

  const mode = group ? "group" : treatment ? "edit" : "new";
  const source = group ?? (treatment ? [treatment] : (preset?.template ?? []));
  const src = source[0];
  const saved = mode === "new" ? undefined : src;
  const canPlan = canPlanTreatment(actor);
  const fields = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "field"), [assets.data]);
  const machines = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "machine"), [assets.data]);
  const initialFields = preset?.fieldIds ?? (preset?.fieldId ? [preset.fieldId] : []);

  const [kind, setKind] = useState<TreatmentKind>(src?.kind ?? preset?.kind ?? "spraying");
  const [date, setDate] = useState(saved?.date ?? preset?.date ?? todayStr());
  const [status, setStatus] = useState<TreatmentStatus>(saved?.status ?? preset?.status ?? (canPlan && date > todayStr() ? "planned" : "done"));
  const [targets, setTargets] = useState<Target[]>(() => {
    if (group) return group.map((r) => newTarget(r.fieldId, { id: r.id, pick: { cropId: r.cropId, season: r.season }, area: inputNumber(r.areaHa, locale), stored: r.products }));
    if (treatment) return [newTarget(treatment.fieldId, { id: treatment.id, pick: { cropId: treatment.cropId, season: treatment.season }, area: inputNumber(treatment.areaHa, locale) })];
    return initialFields.length ? initialFields.map((id) => newTarget(id)) : [newTarget("")];
  });
  const [areaTouched, setAreaTouched] = useState<ReadonlySet<string>>(new Set());
  const [lines, setLines] = useState<Line[]>(() =>
    treatment ? treatment.products.map((p) => newLine(p.productId, { dose: inputNumber(p.dose, locale), quantity: inputNumber(p.quantity, locale), from: "stored", stored: { dose: p.dose, quantity: p.quantity } })) : sharedLines(source, locale),
  );
  const [linesTouched, setLinesTouched] = useState(false);
  const [machineIds, setMachineIds] = useState<string[]>(src?.machineIds ?? []);
  const [performedBy, setPerformedBy] = useState(saved ? (saved.performedBy ?? (status === "planned" ? "" : user.id)) : status === "planned" ? "" : user.id);
  const [f, setF] = useState({
    startTime: saved?.startTime ?? "",
    reason: src?.reason ?? "",
    bbch: saved?.bbch?.toString() ?? "",
    water: inputNumber(src?.waterLPerHa, locale),
    notes: src?.notes ?? "",
  });
  const autoPick = mode === "new" && !initialFields.length && !preset?.ticketId;
  const [picking, setPicking] = useState(preset?.pickFields ?? autoPick);
  // Opened from the quick-add menu on a farm of one field (or none): there is nothing to pick.
  useEffect(() => {
    if (!autoPick || !assets.data || fields.length > 1) return;
    setPicking(false);
    if (fields.length === 1) setTargets((all) => (all.length === 1 && !all[0]!.fieldId ? [newTarget(fields[0]!.id)] : all));
  }, [autoPick, assets.data, fields]);

  const ticketId = saved ? saved.ticketId : (preset?.ticketId ?? null);
  const ticket = (tickets.data ?? []).find((x) => x.id === ticketId);
  const multi = mode === "group" || targets.length > 1;
  const resolved = resolveTargets(targets, { fields, land: land.data ?? [], crops: cropsQuery.data ?? [], date, kind, locale, fallbackNames: new Map(source.map((x) => [x.fieldId, x.fieldName])) });
  const single = resolved[0]!;
  // The crop suggestion needs the fields' crops; saving before they arrive would file the record under no crop.
  const cropsLoading = targets.some((x) => x.fieldId) && cropsQuery.isPending;
  const totalArea = resolved.reduce((sum, r) => sum + (r.areaHa ?? 0), 0);
  const spraying = kind === "spraying";
  /** An untouched record of a group keeps its own amounts exactly. */
  const keepsOwn = (target: Target) => mode === "group" && !linesTouched && !!target.stored && !areaTouched.has(target.key);
  const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
  const lineInfo = lines.map((l) => {
    const p = byId.get(l.productId);
    const typed = parseNumber(l.from === "quantity" ? l.quantity : l.dose);
    const split = splitLine(
      l.from === "quantity" ? null : typed,
      l.from === "quantity" ? typed : null,
      resolved.map((r) => r.areaHa),
    );
    const quantities = resolved.map((r, i) => (keepsOwn(r.target) ? (r.target.stored!.find((s) => s.productId === l.productId)?.quantity ?? null) : split[i]!));
    return { name: p?.name ?? "…", unit: p ? t(`unit.${p.unit}`) : "", quantities, total: quantities.every((q) => q !== null) ? quantities.reduce((s: number, q) => s + q!, 0) : null };
  });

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
  const update = (key: string, patch: Partial<Target>) => setTargets((all) => all.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  // A new area changes the totals: recorded lines follow their dose from then on.
  const setArea = (key: string, value: string | null) => {
    form.clear("areaHa");
    update(key, { area: value });
    setAreaTouched((s) => new Set(s).add(key));
    setLines(unstore);
  };
  const changeStatus = (value: TreatmentStatus) => {
    form.clear("date");
    setStatus(value);
    if (value === "done" && !performedBy) setPerformedBy(user.id);
  };
  const changeDate = (value: string) => {
    form.clear("date");
    setDate(value);
    // A day ahead is a plan.
    if (mode === "new" && canPlan && value > todayStr() && status === "done") changeStatus("planned");
  };
  const pickFields = (ids: string[]) => {
    setPicking(false);
    form.clear("fieldId");
    const next = ids.map((id) => targets.find((x) => x.fieldId === id) ?? newTarget(id));
    setTargets(next.length ? next : [newTarget("")]);
    if (next.length <= 1) setLines(unstore);
  };

  const submit = async () => {
    const found: FieldErrors = {};
    if (!targets.some((x) => x.fieldId)) found.fieldId = multi ? t("plan.pickOne") : t("invalid.required");
    if (!date) found.date = t("invalid.required");
    else if (status === "done" && date > todayStr()) found.date = t("plan.futureDone");
    if (resolved.some((r) => r.areaHa === null || r.areaHa <= 0)) found.areaHa = t("invalid.area");
    const bbch = parseNumber(f.bbch);
    if (spraying && f.bbch.trim() && (bbch === null || !Number.isInteger(bbch) || bbch < 0 || bbch > 99)) found.bbch = t("invalid.value");
    const water = parseNumber(f.water);
    if (spraying && f.water.trim() && (water === null || water <= 0)) found.waterLPerHa = t("invalid.number");
    const sent = lines.map(lineBody);
    if (sent.some((l) => (l.dose ?? l.quantity ?? 0) <= 0)) found.products = t("invalid.number");
    if (!form.check(found)) return;
    const shared = {
      kind,
      status,
      date,
      startTime: spraying ? f.startTime || null : null,
      ticketId,
      machineIds,
      performedBy: performedBy || null,
      reason: spraying ? f.reason : null,
      bbch: spraying ? bbch : null,
      waterLPerHa: spraying ? water : null,
      notes: f.notes,
      products: sent,
    };
    const okText = status === "planned" ? t("plan.saved") : t("treatment.saved");
    setBusy(true);
    let result: unknown;
    if (!multi) {
      const body: TreatmentInput = { ...shared, fieldId: single.target.fieldId, cropId: single.cropPick.cropId, season: single.cropPick.season, areaHa: single.areaHa! };
      result = treatment ? await act(() => orgApi.put("/treatments/:id", { id: treatment.id }, body), okText, form) : await act(() => orgApi.post("/treatments", body), okText, form);
    } else {
      const body: TreatmentBatchInput = {
        ...shared,
        fields: resolved.map((r) => ({
          id: r.target.id,
          fieldId: r.target.fieldId,
          cropId: r.cropPick.cropId,
          season: r.cropPick.season,
          areaHa: r.areaHa!,
          products: keepsOwn(r.target) ? r.target.stored!.map((p) => ({ productId: p.productId, dose: p.dose, quantity: p.quantity })) : undefined,
        })),
      };
      result = group ? await act(() => orgApi.put("/treatments/group/:groupId", { groupId: group[0]!.groupId! }, body), okText, form) : await act(() => orgApi.post("/treatments/batch", body), okText, form);
    }
    setBusy(false);
    if (!result) return;
    onClose();
    // A harvest is usually followed by what it gave.
    if (mode === "new" && !multi && kind === "harvest" && status === "done") forms.open({ kind: "yield", preset: { fieldId: single.target.fieldId, cropId: single.cropPick.cropId, season: single.cropPick.season, date, areaHa: single.areaHa!, ticketId } });
  };

  const remove = async () => {
    const what = { kind: t(`treatmentKind.${src!.kind}`), date: fmt.day(src!.date) };
    if (group) {
      if (!(await confirm({ title: t("treatment.deleteTitle"), message: t("plan.deleteGroupText", { ...what, n: group.length }), confirmLabel: t("common.delete"), danger: true }))) return;
      if (await act(() => orgApi.del("/treatments/group/:groupId", { groupId: group[0]!.groupId! }), t("treatment.deleted"))) onClose();
      return;
    }
    if (!(await confirm({ title: t("treatment.deleteTitle"), message: t("treatment.deleteText", what), confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/treatments/:id", { id: treatment!.id }), t("treatment.deleted"))) onClose();
  };

  const mayEdit = !!saved && source.every((x) => canEditFieldRecord(actor, x.createdBy));
  const dateField = (
    <Field label={t("treatment.date")} error={form.of("date")}>
      <Input type="date" value={date} onChange={(e) => changeDate(e.target.value)} />
    </Field>
  );

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      title={!saved ? t("treatment.new") : group ? t("plan.editGroup", { n: group.length }) : t("treatment.edit")}
      footer={
        <>
          {mayEdit && (
            <Button variant="danger" className="mr-auto" icon={<Trash2 size={17} aria-hidden />} onClick={remove}>
              {t("common.delete")}
            </Button>
          )}
          {saved && can("fieldwork.record") && (
            <Button variant="ghost" icon={<Copy size={17} aria-hidden />} aria-label={t("plan.copy")} onClick={() => setCopying(true)}>
              <span className="max-sm:hidden">{t("plan.copy")}</span>
            </Button>
          )}
          {saved?.status === "planned" && canCompleteTreatment(actor) && (
            <Button icon={<CheckCircle2 size={17} aria-hidden />} aria-label={t("plan.markDone")} onClick={() => forms.open({ kind: "treatmentDone", items: source })}>
              <span className="max-sm:hidden">{t("plan.markDone")}</span>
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
        {(canPlan || status === "planned") && (
          <Group label={t("plan.status")} className="sm:col-span-2">
            <Segmented
              className={`flex w-full ${tapHeightOptions}`}
              label={t("plan.status")}
              value={status}
              onChange={changeStatus}
              options={(["done", "planned"] as const).filter((s) => canPlan || s === status).map((s) => ({ value: s, label: t(`treatmentStatus.${s}`) }))}
            />
          </Group>
        )}
        <KindPicker value={kind} onChange={setKind} />
        {multi ? (
          <>
            {dateField}
            <MultiTargets
              resolved={resolved}
              date={date}
              lines={lineInfo}
              onPick={(key, v) => update(key, { pick: v })}
              onArea={setArea}
              onRemove={(key) => setTargets((all) => (all.length > 1 ? all.filter((x) => x.key !== key) : [newTarget("")]))}
              onChange={() => setPicking(true)}
              error={form.of("fieldId") ?? form.of("areaHa")}
            />
          </>
        ) : (
          <SingleTarget
            r={single}
            fields={fields}
            date={date}
            dateField={dateField}
            errors={{ fieldId: form.of("fieldId"), areaHa: form.of("areaHa") }}
            extraOption={treatment ? { id: treatment.fieldId, name: treatment.fieldName } : undefined}
            onSeveral={mode === "new" && fields.length > 1 ? () => setPicking(true) : undefined}
            onField={(id) => {
              form.clear("fieldId");
              setTargets([newTarget(id)]);
              setLines(unstore);
            }}
            onPick={(v) => {
              update(single.target.key, { pick: v, area: null });
              setLines(unstore);
            }}
            onArea={(value) => setArea(single.target.key, value)}
          />
        )}
        <div className="sm:col-span-2">
          {group && !sameDoses(group) && <p className="mb-2 text-sm text-muted">{t("plan.dosesDiffer")}</p>}
          <TreatmentProducts
            lines={lines}
            onChange={(next) => {
              form.clear("products");
              setLinesTouched(true);
              setLines(next);
            }}
            areaHa={totalArea || null}
            kind={kind}
            products={products.data ?? []}
            crops={resolved.flatMap((r) => (r.crop ? [r.crop.crop] : []))}
            date={date}
            error={form.of("products")}
          />
        </div>
        {multi && <TreatmentTotals areaHa={totalArea} lines={lineInfo} waterLPerHa={spraying ? parseNumber(f.water) : null} />}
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
            <Field label={t("treatment.water")} error={form.of("waterLPerHa")} hint={!multi && parseNumber(f.water) && single.areaHa ? t("plan.waterTotal", { value: fmt.number(Math.round(parseNumber(f.water)! * single.areaHa)) }) : undefined}>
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
        <Field label={status === "planned" ? t("plan.performedBy") : t("treatment.performedBy")}>
          <Select value={performedBy} onChange={(e) => setPerformedBy(e.target.value)}>
            {status === "planned" && <option value="">{t("plan.nobodyYet")}</option>}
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
      {picking && (
        <FieldPicker
          selected={targets.flatMap((x) => (x.fieldId ? [x.fieldId] : []))}
          date={date}
          kind={kind}
          multiple={mode !== "edit"}
          onClose={() => setPicking(false)}
          onDone={pickFields}
        />
      )}
      {copying && <CopyTreatment items={source} onClose={() => setCopying(false)} />}
    </Modal>
  );
}
