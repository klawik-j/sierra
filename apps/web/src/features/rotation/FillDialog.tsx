import { useMemo, useState } from "react";
import { cropCodes, cropKey, cropRoles, yieldUnits, type CropCode, type CropRole, type YieldUnit } from "@sierra/shared";
import { Button, Field, Input, Modal, Segmented, Select, tapHeightOptions } from "../../core/ui";
import { useLocale, useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { cropName, parseNumber } from "../fieldwork";
import { FieldChecklist, PickChip, toggle } from "./FieldChecklist";
import type { RotationRow } from "./grid";

/**
 * One crop on several fields of a season in one go: pick the season, the crop and the fields (quick picks: fields with
 * no crop yet, all, or the fields of one crop the season before, which is how a rotation is planned).
 */
export function FillDialog({ rows, seasons, initialSeason, initialFields, onClose }: { rows: readonly RotationRow[]; seasons: readonly number[]; initialSeason: number; initialFields?: string[]; onClose: () => void }) {
  const t = useT();
  const { locale } = useLocale();
  const orgApi = useOrgApi();
  const act = useAct();
  const [season, setSeason] = useState(initialSeason);
  const [f, setF] = useState({ crop: "winter_wheat" as CropCode, name: "", variety: "", role: "main" as CropRole, plannedYield: "", plannedUnit: "t" as YieldUnit });
  const empty = (season: number) => rows.filter((r) => !(r.cells.get(season) ?? []).some((c) => c.role === "main")).map((r) => r.fieldId);
  const [picked, setPicked] = useState<string[]>(() => initialFields ?? empty(initialSeason));
  const [busy, setBusy] = useState(false);
  const form = useFormErrors({ crop: t("crops.crop"), name: t("crops.name"), variety: t("crops.variety"), plannedYield: t("crops.plannedYield"), fieldIds: t("rotation.fields") });
  const codes = useMemo(() => cropCodes.filter((c) => c !== "other").sort((a, b) => t(`crop.${a}`).localeCompare(t(`crop.${b}`), locale)), [t, locale]);
  const bind = (key: keyof typeof f) => ({
    value: f[key],
    onChange: (e: { target: { value: string } }) => {
      form.clear(key);
      setF((p) => ({ ...p, [key]: e.target.value }));
    },
  });

  const before = season - 1;
  const previousGroups = useMemo(() => {
    const groups = new Map<string, { label: string; ids: string[] }>();
    for (const r of rows) {
      const lead = (r.cells.get(before) ?? []).find((c) => c.role === "main");
      if (!lead) continue;
      const key = cropKey(lead.crop, lead.name);
      const g = groups.get(key) ?? { label: cropName(t, lead), ids: [] };
      g.ids.push(r.fieldId);
      groups.set(key, g);
    }
    return [...groups.entries()];
  }, [rows, before, t]);
  const same = (ids: string[]) => ids.length === picked.length && ids.every((id) => picked.includes(id));
  const emptyNow = empty(season);
  const all = rows.map((r) => r.fieldId);

  const submit = async () => {
    const found: FieldErrors = {};
    if (f.crop === "other" && !f.name.trim()) found.name = t("invalid.required");
    const planned = parseNumber(f.plannedYield);
    if (f.plannedYield.trim() && (planned === null || planned <= 0)) found.plannedYield = t("invalid.number");
    if (!picked.length) found.fieldIds = t("rotation.pickFields");
    if (!form.check(found)) return;
    setBusy(true);
    const result = await act(() => orgApi.post("/rotation/fill", { season, fieldIds: picked, crop: f.crop, name: f.name, variety: f.variety, role: f.role, plannedYield: planned, plannedUnit: f.plannedUnit }), t("rotation.filled", { n: picked.length }), form);
    setBusy(false);
    if (result) onClose();
  };

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      onSubmit={submit}
      title={t("rotation.fillTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t("rotation.fillSave", { n: picked.length })}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("crops.season")}>
            <Select
              value={season}
              onChange={(e) => {
                const next = Number(e.target.value);
                setSeason(next);
                if (!initialFields) setPicked(empty(next));
              }}
            >
              {seasons.map((s) => (
                <option key={s} value={s}>
                  {t("fieldwork.season", { year: s })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("crops.crop")} error={form.of("crop")}>
            <Select {...bind("crop")}>
              {codes.map((c) => (
                <option key={c} value={c}>
                  {t(`crop.${c}`)}
                </option>
              ))}
              <option value="other">{t("crop.other")}</option>
            </Select>
          </Field>
          {f.crop === "other" && (
            <Field label={t("crops.name")} error={form.of("name")}>
              <Input {...bind("name")} maxLength={80} placeholder={t("crops.namePlaceholder")} />
            </Field>
          )}
          <Field label={t("crops.variety")} error={form.of("variety")}>
            <Input {...bind("variety")} maxLength={80} />
          </Field>
          <Field label={`${t("crops.plannedYield")} (${t(`yieldUnit.${f.plannedUnit}`)}/ha)`} hint={t("rotation.fillPlanHint")} error={form.of("plannedYield")}>
            <div className="flex gap-2">
              <Input {...bind("plannedYield")} inputMode="decimal" className="min-w-0 flex-1" />
              <Select {...bind("plannedUnit")} aria-label={t("yield.unit")} className="w-20 shrink-0">
                {yieldUnits.map((u) => (
                  <option key={u} value={u}>
                    {t(`yieldUnit.${u}`)}
                  </option>
                ))}
              </Select>
            </div>
          </Field>
          <div>
            <p className="mb-1.5 text-sm font-semibold">{t("crops.role")}</p>
            <Segmented label={t("crops.role")} value={f.role} onChange={(role) => setF((p) => ({ ...p, role }))} options={cropRoles.map((r) => ({ value: r, label: t(`cropRole.${r}`) }))} className={`flex ${tapHeightOptions}`} />
          </div>
        </div>
        <div className="grid gap-2.5">
          <p className="text-sm font-semibold">
            {t("rotation.fields")} {form.of("fieldIds") && <span className="font-semibold text-danger">· {form.of("fieldIds")}</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <PickChip active={same(emptyNow)} onClick={() => setPicked(emptyNow)}>
              {t("rotation.pickEmpty")} <span className="font-semibold text-muted">· {emptyNow.length}</span>
            </PickChip>
            <PickChip active={same(all)} onClick={() => setPicked(same(all) ? [] : all)}>
              {t("rotation.pickAll")} <span className="font-semibold text-muted">· {all.length}</span>
            </PickChip>
            {previousGroups.map(([key, g]) => (
              <PickChip key={key} active={same(g.ids)} onClick={() => setPicked(g.ids)}>
                {t("rotation.pickAfter", { crop: g.label })} <span className="font-semibold text-muted">· {g.ids.length}</span>
              </PickChip>
            ))}
          </div>
          <FieldChecklist rows={rows} picked={picked} onToggle={(id) => setPicked((p) => toggle(p, id))} season={season} before={before} />
        </div>
      </div>
    </Modal>
  );
}
