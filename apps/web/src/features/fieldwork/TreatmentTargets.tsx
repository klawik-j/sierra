import { AlertTriangle, MapPinned, Sprout, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { fieldAreaIn, treatmentKinds, type AssetDto, type CropDto, type FieldDto, type TreatmentKind, type TreatmentLineDto } from "@sierra/shared";
import { Button, cx, Field, Group, IconButton, Input, Select } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { CropForm } from "./CropForm";
import { CropPick, suggestedPick, type CropPickValue } from "./CropPick";
import { cropColor, inputNumber, parseNumber, treatmentIcons } from "./labels";

/** A field the treatment is done on. Its crop and area follow the field, the day and the kind until the user sets them. */
export interface Target {
  key: string;
  /** The record this field already has (editing). */
  id?: string;
  fieldId: string;
  pick: CropPickValue | null;
  area: string | null;
  /** A record of a group being edited: its own amounts, kept exactly while nothing that changes them is touched. */
  stored?: TreatmentLineDto[];
}

let nextKey = 0;
export const newTarget = (fieldId: string, init: Partial<Target> = {}): Target => ({ key: `t${nextKey++}`, fieldId, pick: null, area: null, ...init });

export interface Resolved {
  target: Target;
  name: string;
  crops: CropDto[];
  cropPick: CropPickValue;
  crop?: CropDto;
  defaultArea: number | null;
  /** Where the default area comes from: the crop's own, the field's treated area (without excluded areas), or the field's. */
  defaultBasis: "crop" | "treatable" | "field";
  /** The field's area in the season, for the hint next to a treated area. */
  fieldAreaHa: number | null;
  areaText: string;
  areaHa: number | null;
  /** The field has no crop for this work and nobody chose "no crop" on purpose. */
  unresolved: boolean;
}

/** Work that is not done on the areas of a field marked as not treated (buffer strips by water, ponds). */
const keepsOffExclusions: TreatmentKind[] = ["spraying", "fertilizing"];

/**
 * Works out each field's crop (suggested, FR-C4) and area from the day and the kind: the crop's area, else for a
 * spraying or fertilizing the field's treated area (its area in the season less its excluded areas), else its area.
 */
export function resolveTargets(targets: Target[], ctx: { fields: AssetDto[]; land: FieldDto[]; crops: CropDto[]; date: string; kind: TreatmentKind; locale: string; fallbackNames?: Map<string, string> }): Resolved[] {
  return targets.map((target) => {
    const crops = target.fieldId ? ctx.crops.filter((c) => c.fieldId === target.fieldId) : [];
    const cropPick = target.pick ?? suggestedPick(crops, ctx.date, ctx.kind);
    const crop = crops.find((c) => c.id === cropPick.cropId);
    const land = ctx.land.find((l) => l.assetId === target.fieldId);
    const fieldAreaHa = land ? fieldAreaIn(land, cropPick.season) : null;
    const treatable = land && fieldAreaHa !== null && land.excludedAreaHa > 0 && keepsOffExclusions.includes(ctx.kind) ? Math.round(Math.max(0, fieldAreaHa - land.excludedAreaHa) * 1e4) / 1e4 : null;
    const defaultBasis = crop?.areaHa ? "crop" : treatable !== null ? "treatable" : "field";
    const defaultArea = crop?.areaHa ?? treatable ?? fieldAreaHa;
    const areaText = target.area ?? inputNumber(defaultArea, ctx.locale);
    const name = ctx.fields.find((f) => f.id === target.fieldId)?.name ?? ctx.fallbackNames?.get(target.fieldId) ?? "";
    return { target, name, crops, cropPick, crop, defaultArea, defaultBasis, fieldAreaHa, areaText, areaHa: parseNumber(areaText), unresolved: !!target.fieldId && !target.pick && !cropPick.cropId };
  });
}

/** Says a field has no crop for the work and lets a manager set one without leaving the form. */
function NoCrop({ r }: { r: Resolved }) {
  const t = useT();
  const { can } = useOrg();
  const [adding, setAdding] = useState(false);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-warn">
      <AlertTriangle size={15} aria-hidden className="shrink-0" />
      <span>{t("plan.noCropFor", { year: r.cropPick.season })}</span>
      {can("fieldwork.manage") && (
        <Button size="sm" variant="soft" className="max-lg:min-h-tap" icon={<Sprout size={15} aria-hidden />} onClick={() => setAdding(true)}>
          {t("crops.set")}
        </Button>
      )}
      {adding && <CropForm onTop preset={{ fieldId: r.target.fieldId, season: r.cropPick.season }} onClose={() => setAdding(false)} />}
    </div>
  );
}

/** One field, as quick as it has always been: the field, the day, the crop and the area; "Several fields" opens the picker. */
export function SingleTarget({
  r,
  fields,
  date,
  onField,
  onPick,
  onArea,
  onSeveral,
  dateField,
  errors,
  extraOption,
}: {
  r: Resolved;
  fields: AssetDto[];
  date: string;
  onField: (id: string) => void;
  onPick: (v: CropPickValue) => void;
  onArea: (text: string) => void;
  onSeveral?: () => void;
  dateField: ReactNode;
  errors: { fieldId?: string; areaHa?: string };
  extraOption?: { id: string; name: string };
}) {
  const t = useT();
  const fmt = useFmt();
  return (
    <>
      <Field label={t("treatment.field")} error={errors.fieldId}>
        <div className="flex gap-2">
          <Select className="min-w-0 flex-1" value={r.target.fieldId} onChange={(e) => onField(e.target.value)}>
            <option value="">—</option>
            {fields.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            {extraOption && !fields.some((a) => a.id === extraOption.id) && <option value={extraOption.id}>{extraOption.name}</option>}
          </Select>
          {onSeveral && (
            <Button className="shrink-0" icon={<MapPinned size={17} aria-hidden />} onClick={onSeveral}>
              {t("plan.several")}
            </Button>
          )}
        </div>
      </Field>
      {dateField}
      <div>
        <CropPick crops={r.crops} date={date} value={r.cropPick} onChange={onPick} />
        {r.unresolved && <NoCrop r={r} />}
      </div>
      <Field label={t("treatment.area")} hint={r.defaultArea ? (r.defaultBasis === "treatable" ? t("treatment.areaTreatable", { area: fmt.ha(r.defaultArea), field: fmt.ha(r.fieldAreaHa!) }) : t("treatment.areaHint", { area: fmt.ha(r.defaultArea) })) : undefined} error={errors.areaHa}>
        <Input inputMode="decimal" value={r.areaText} onChange={(e) => onArea(e.target.value)} />
      </Field>
    </>
  );
}

export interface LineInfo {
  name: string;
  unit: string;
  /** Per field, in the order of the targets; null where it cannot be worked out yet. */
  quantities: (number | null)[];
}

/** Several fields: each with its crop and area and what it gets of every product; a field without a crop stands out. */
export function MultiTargets({ resolved, date, lines, onPick, onArea, onRemove, onChange, error }: { resolved: Resolved[]; date: string; lines: LineInfo[]; onPick: (key: string, v: CropPickValue) => void; onArea: (key: string, text: string) => void; onRemove: (key: string) => void; onChange: () => void; error?: string }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const total = resolved.reduce((sum, r) => sum + (r.areaHa ?? 0), 0);
  const missing = resolved.filter((r) => r.unresolved);
  return (
    <section className="grid gap-2.5 sm:col-span-2" aria-label={t("plan.fieldsTitle")}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-bold">
          {t("plan.fieldsTitle")} <span className="font-semibold text-muted">· {t("plan.summary", { n: resolved.length, area: fmt.ha(Math.round(total * 1e4) / 1e4) })}</span>
        </h3>
        <Button size="sm" className="max-lg:min-h-tap" icon={<MapPinned size={16} aria-hidden />} onClick={onChange}>
          {t("plan.change")}
        </Button>
      </div>
      {missing.length > 0 && (
        <p role="status" className="flex gap-2 rounded-card bg-warn-soft p-3 text-sm text-warn">
          <AlertTriangle size={17} aria-hidden className="mt-0.5 shrink-0" />
          <span>
            <b>{t("plan.missingCrops", { n: missing.length, fields: missing.map((r) => r.name).join(", ") })}</b> {t("plan.missingCropsText")}
          </span>
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {resolved.map((r, i) => (
          <li key={r.target.key} aria-label={r.name} className={cx("rounded-card border bg-surface-2 p-3", r.unresolved ? "border-warn" : "border-line")}>
            <div className="flex items-start gap-2">
              <span className="mt-1.5 size-3 shrink-0 rounded-full ring-1 ring-black/15" style={{ background: cropColor(r.crop) }} aria-hidden />
              <p className="min-w-0 flex-1 pt-0.5 font-bold break-words">{r.name}</p>
              <IconButton label={t("plan.removeField", { field: r.name })} className="-mr-1.5 -mt-1.5" onClick={() => onRemove(r.target.key)}>
                <X size={18} aria-hidden />
              </IconButton>
            </div>
            <div className="mt-1 grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
              <CropPick crops={r.crops} date={date} value={r.cropPick} onChange={(v) => onPick(r.target.key, v)} />
              <Field label={t("plan.area")}>
                <Input inputMode="decimal" value={r.areaText} aria-invalid={!!error && !(r.areaHa && r.areaHa > 0)} onChange={(e) => onArea(r.target.key, e.target.value)} />
              </Field>
            </div>
            {r.defaultBasis === "treatable" && <p className="mt-1 text-xs text-muted">{t("treatment.areaTreatableShort", { field: fmt.ha(r.fieldAreaHa!) })}</p>}
            {r.unresolved && <NoCrop r={r} />}
            {lines.some((l) => l.quantities[i] !== null) && (
              <p className="mt-1.5 text-sm text-muted">
                {lines
                  .filter((l) => l.quantities[i] !== null)
                  .map((l) => `${l.name}: ${inputNumber(l.quantities[i], locale)} ${l.unit}`)
                  .join(" · ")}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What to load: the area, each product in total and, for a spraying, the spray liquid. */
export function TreatmentTotals({ areaHa, lines, waterLPerHa }: { areaHa: number; lines: { name: string; unit: string; total: number | null }[]; waterLPerHa: number | null }) {
  const t = useT();
  const fmt = useFmt();
  const shown = lines.filter((l) => l.total !== null);
  return (
    <div className="rounded-card border border-primary/40 bg-primary-soft p-3.5 text-primary-ink sm:col-span-2">
      <p className="text-sm font-bold uppercase tracking-wide">{t("plan.load")}</p>
      <dl className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 text-[0.9375rem]">
        <dt>{t("plan.totalArea")}</dt>
        <dd className="text-right font-bold tabular-nums">{fmt.ha(Math.round(areaHa * 1e4) / 1e4)}</dd>
        {shown.map((l) => (
          <div key={l.name} className="contents">
            <dt className="truncate">{l.name}</dt>
            <dd className="text-right font-bold tabular-nums">
              {fmt.number(Math.round(l.total! * 1e4) / 1e4)} {l.unit}
            </dd>
          </div>
        ))}
        {waterLPerHa !== null && waterLPerHa > 0 && (
          <>
            <dt>{t("plan.water")}</dt>
            <dd className="text-right font-bold tabular-nums">{fmt.number(Math.round(waterLPerHa * areaHa))} l</dd>
          </>
        )}
      </dl>
    </div>
  );
}

/** The kind of work as six big buttons. */
export function KindPicker({ value, onChange }: { value: TreatmentKind; onChange: (k: TreatmentKind) => void }) {
  const t = useT();
  return (
    <Group label={t("treatment.kind")} className="sm:col-span-2">
      <div role="radiogroup" aria-label={t("treatment.kind")} className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {treatmentKinds.map((k) => {
          const Icon = treatmentIcons[k];
          return (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={value === k}
              onClick={() => onChange(k)}
              className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-control border px-1 text-xs font-bold transition-colors duration-150 ${value === k ? "border-primary bg-primary-soft text-primary-ink" : "border-line bg-surface text-muted hover:text-fg"}`}
            >
              <Icon size={20} aria-hidden />
              {t(`treatmentKind.${k}`)}
            </button>
          );
        })}
      </div>
    </Group>
  );
}
