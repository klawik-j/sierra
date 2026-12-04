import { Pencil, Target } from "lucide-react";
import { useState } from "react";
import { cropPlans, summarizePlans, yieldUnits, type CropCode, type CropDto, type CropPlanSummary, type YieldDto, type YieldUnit } from "@sierra/shared";
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Select, tapHeight } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors } from "../../core/validation";
import { cropColor, cropName, inputNumber, parseNumber } from "../fieldwork";
import { CropDot } from "./CropChip";
import { rowArea, type RotationRow } from "./grid";

const round = (n: number) => Math.round(n * 100) / 100;

/** "92%" against the plan, green from 100%, amber below 90%. */
function Ratio({ ratio }: { ratio: number | null }) {
  if (ratio === null) return null;
  const pct = Math.round(ratio * 100);
  return <Badge tone={pct >= 100 ? "primary" : pct >= 90 ? "neutral" : "warn"}>{`${pct}%`}</Badge>;
}

/**
 * Planned against recorded yield in the chosen season: per crop over its fields (with the plan set for all of them in
 * one go) and per field. The recorded yield per hectare is over the harvested hectares, so part of a harvest compares
 * fairly.
 */
export function PlanView({ rows, season, yields, manage, onEdit }: { rows: readonly RotationRow[]; season: number; yields: readonly YieldDto[]; manage: boolean; onEdit: (crop: CropDto) => void }) {
  const t = useT();
  const fmt = useFmt();
  const [editing, setEditing] = useState<CropPlanSummary | null>(null);
  const area = new Map(rows.map((r) => [r.fieldId, rowArea(r, season)]));
  const crops = rows.flatMap((r) => (r.cells.get(season) ?? []).filter((c) => c.role === "main"));
  const plans = cropPlans(crops, yields, (id) => area.get(id) ?? null);
  const summary = summarizePlans(plans);
  const q = (n: number | null, unit: YieldUnit) => (n === null ? "—" : `${fmt.number(round(n))} ${t(`yieldUnit.${unit}`)}`);
  const perHa = (n: number | null, unit: YieldUnit) => (n === null ? "—" : `${fmt.number(round(n))} ${t(`yieldUnit.${unit}`)}/ha`);

  if (!crops.length) return <EmptyState icon={<Target size={22} aria-hidden />} title={t("rotation.plan.empty")} text={t("rotation.plan.emptyText")} />;
  return (
    <div className="grid gap-4">
      <section aria-label={t("rotation.plan.byCrop")} className="grid gap-2.5">
        <h2 className="text-base font-bold">{t("rotation.plan.byCrop")}</h2>
        <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
          {summary.map((s) => (
            <li key={s.key}>
              <Card className="grid h-full gap-2 p-4" role="group" aria-label={cropName(t, s)}>
                <div className="flex items-center gap-2">
                  <CropDot color={cropColor(s)} className="size-3" />
                  <span className="min-w-0 flex-1 truncate font-bold">{cropName(t, s)}</span>
                  <span className="shrink-0 text-sm text-muted">
                    {fmt.ha(s.areaHa)} · {t("rotation.fieldCount", { n: s.fields })}
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted">{t("rotation.plan.planned")}</dt>
                  <dd className="text-right font-semibold tabular-nums">
                    <span className="block">{perHa(s.plannedPerHa, s.unit)}</span>
                    <span className="block font-normal text-muted">{q(s.plannedTotal, s.unit)}</span>
                  </dd>
                  <dt className="text-muted">{t("rotation.plan.actual")}</dt>
                  <dd className="text-right font-semibold tabular-nums">
                    <span className="block">{perHa(s.actualPerHa, s.unit)}</span>
                    <span className="block font-normal text-muted">{s.actualTotal === null ? t("rotation.plan.noHarvest") : `${q(s.actualTotal, s.unit)} · ${fmt.ha(s.harvestedHa)}`}</span>
                  </dd>
                </dl>
                <div className="mt-auto flex flex-wrap items-center gap-2">
                  <Ratio ratio={s.ratio} />
                  {s.plannedHa > 0 && s.plannedHa < s.areaHa - 0.005 && <span className="text-xs text-muted">{t("rotation.plan.partial", { area: fmt.ha(s.plannedHa) })}</span>}
                  {manage && (
                    <Button size="sm" variant="ghost" className={`ml-auto ${tapHeight}`} icon={<Pencil size={15} aria-hidden />} onClick={() => setEditing(s)}>
                      {t("rotation.plan.setAll")}
                    </Button>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label={t("rotation.plan.byField")} className="grid gap-2.5">
        <h2 className="text-base font-bold">{t("rotation.plan.byField")}</h2>
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface lg:hidden">
          {plans.map((p) => {
            const crop = crops.find((c) => c.id === p.cropId)!;
            return (
              <li key={p.cropId}>
                <button type="button" disabled={!manage} onClick={() => onEdit(crop)} className="grid min-h-tap w-full gap-1 px-3.5 py-2.5 text-left text-sm enabled:hover:bg-surface-2">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 flex-1 truncate text-[0.9375rem] font-bold">{crop.fieldName}</span>
                    <Ratio ratio={p.ratio} />
                  </span>
                  <span className="flex items-center gap-1.5 text-muted">
                    <CropDot color={cropColor(crop)} />
                    {cropName(t, crop)}
                    {p.areaHa !== null && ` · ${fmt.ha(p.areaHa)}`}
                  </span>
                  <span className="grid grid-cols-2 gap-2 tabular-nums">
                    <span>
                      <span className="block text-xs text-muted">{t("rotation.plan.planned")}</span>
                      {perHa(p.plannedPerHa, p.unit)} · {q(p.plannedTotal, p.unit)}
                    </span>
                    <span>
                      <span className="block text-xs text-muted">{t("rotation.plan.actual")}</span>
                      {perHa(p.actualPerHa, p.unit)} · {q(p.actualTotal, p.unit)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="overflow-x-auto rounded-card border border-line bg-surface max-lg:hidden">
          <table className="w-full min-w-[36rem] text-sm">
            <thead className="bg-surface-2 text-left text-xs font-bold uppercase tracking-wide text-muted">
              <tr>
                <th className="px-3 py-2">{t("rotation.field")}</th>
                <th className="px-3 py-2">{t("crops.crop")}</th>
                <th className="px-3 py-2 text-right">{t("rotation.plan.planned")}</th>
                <th className="px-3 py-2 text-right">{t("rotation.plan.actual")}</th>
                <th className="px-3 py-2 text-right">%</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {plans.map((p) => {
                const crop = crops.find((c) => c.id === p.cropId)!;
                return (
                  <tr key={p.cropId}>
                    <th scope="row" className="px-3 py-2 text-left font-bold">
                      {crop.fieldName}
                      <span className="block text-xs font-normal text-muted">{p.areaHa !== null ? fmt.ha(p.areaHa) : t("rotation.noArea")}</span>
                    </th>
                    <td className="px-3 py-2">
                      <button type="button" disabled={!manage} onClick={() => onEdit(crop)} className="-my-1 inline-flex min-h-9 items-center gap-1.5 rounded-control px-1 text-left enabled:hover:bg-surface-2 max-lg:min-h-tap">
                        <CropDot color={cropColor(crop)} />
                        {cropName(t, crop)}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {perHa(p.plannedPerHa, p.unit)}
                      <span className="block text-xs text-muted">{q(p.plannedTotal, p.unit)}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {perHa(p.actualPerHa, p.unit)}
                      <span className="block text-xs text-muted">{q(p.actualTotal, p.unit)}</span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Ratio ratio={p.ratio} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted">{t("rotation.plan.note")}</p>
      </section>
      {editing && <PlannedYieldDialog season={season} crop={editing.crop} name={editing.name} unit={editing.unit} perHa={editing.plannedPerHa} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** The same planned yield for every field growing a crop in the season. */
function PlannedYieldDialog({ season, crop, name, unit, perHa, onClose }: { season: number; crop: CropCode; name: string | null; unit: YieldUnit; perHa: number | null; onClose: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const orgApi = useOrgApi();
  const act = useAct();
  const [value, setValue] = useState(inputNumber(perHa === null ? null : round(perHa), locale));
  const [plannedUnit, setUnit] = useState<YieldUnit>(unit);
  const [busy, setBusy] = useState(false);
  const form = useFormErrors({ plannedYield: t("crops.plannedYield") });
  const submit = async () => {
    const planned = parseNumber(value);
    if (value.trim() && (planned === null || planned <= 0)) return form.check({ plannedYield: t("invalid.number") });
    setBusy(true);
    const result = await act(() => orgApi.put("/rotation/planned-yield", { season, crop, name, plannedYield: planned, plannedUnit }), t("crops.plannedAllSaved"), form);
    setBusy(false);
    if (result) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      title={t("rotation.plan.setTitle", { crop: cropName(t, { crop, name }), year: season })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
        <Field label={`${t("crops.plannedYield")} (${t(`yieldUnit.${plannedUnit}`)}/ha)`} hint={t("rotation.plan.setHint")} error={form.of("plannedYield")}>
          <Input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" autoFocus />
        </Field>
        <Field label={t("yield.unit")}>
          <Select value={plannedUnit} onChange={(e) => setUnit(e.target.value as YieldUnit)}>
            {yieldUnits.map((u) => (
              <option key={u} value={u}>
                {t(`yieldUnit.${u}`)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}
