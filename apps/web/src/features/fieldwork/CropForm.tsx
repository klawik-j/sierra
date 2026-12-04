import { Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { cropCodes, cropEppoCodes, cropRoles, yieldUnits, type CropCode, type CropDto, type CropRole, type YieldUnit } from "@sierra/shared";
import { Button, Field, Input, Modal, Segmented, Select, Textarea, Toggle, useConfirm, tapHeightOptions } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { useAssets } from "../assets";
import { useFields } from "../fields";
import { cropName, currentSeason, inputNumber, parseNumber, seasonChoices } from "./labels";

/** Set what a field grows in a season, or correct it. */
/** `onTop`: opened from another dialog (the treatment form sets a missing crop without leaving it). */
export function CropForm({ crop, preset, onClose, onTop }: { crop?: CropDto; preset?: { fieldId?: string; season?: number }; onClose: () => void; onTop?: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const fmt = useFmt();
  const { can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const assets = useAssets();
  const land = useFields();
  const [busy, setBusy] = useState(false);
  const fields = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "field"), [assets.data]);
  const [f, setF] = useState({
    fieldId: crop?.fieldId ?? preset?.fieldId ?? "",
    season: String(crop?.season ?? preset?.season ?? currentSeason()),
    crop: (crop?.crop ?? "winter_wheat") as CropCode,
    name: crop?.name ?? "",
    variety: crop?.variety ?? "",
    role: (crop?.role ?? "main") as CropRole,
    areaHa: inputNumber(crop?.areaHa, locale),
    notes: crop?.notes ?? "",
    plannedYield: inputNumber(crop?.plannedYield, locale),
    plannedUnit: (crop?.plannedUnit ?? "t") as YieldUnit,
  });
  const [sameForAll, setSameForAll] = useState(false);
  const form = useFormErrors({ fieldId: t("treatment.field"), season: t("crops.season"), crop: t("crops.crop"), name: t("crops.name"), variety: t("crops.variety"), areaHa: t("crops.area"), notes: t("treatment.notes"), plannedYield: t("crops.plannedYield") });
  const bind = (key: keyof typeof f) => ({
    value: f[key],
    onChange: (e: { target: { value: string } }) => {
      form.clear(key);
      setF((p) => ({ ...p, [key]: e.target.value }));
    },
  });
  // Sorted by name in the user's language, with "other" last.
  const codes = useMemo(() => cropCodes.filter((c) => c !== "other").sort((a, b) => t(`crop.${a}`).localeCompare(t(`crop.${b}`), locale)), [t, locale]);

  const submit = async () => {
    const found: FieldErrors = {};
    if (!f.fieldId) found.fieldId = t("invalid.required");
    if (f.crop === "other" && !f.name.trim()) found.name = t("invalid.required");
    const area = parseNumber(f.areaHa);
    if (f.areaHa.trim() && (area === null || area <= 0)) found.areaHa = t("invalid.area");
    const planned = parseNumber(f.plannedYield);
    if (f.plannedYield.trim() && (planned === null || planned <= 0)) found.plannedYield = t("invalid.number");
    if (!form.check(found)) return;
    const body = { season: Number(f.season), crop: f.crop, name: f.name, variety: f.variety, role: f.role, areaHa: area, notes: f.notes, plannedYield: planned, plannedUnit: f.plannedUnit };
    setBusy(true);
    let result: unknown = crop ? await act(() => orgApi.put("/crops/:id", { id: crop.id }, body), sameForAll ? undefined : t("common.saved"), form) : await act(() => orgApi.post("/crops", { ...body, fieldId: f.fieldId }), sameForAll ? undefined : t("common.saved"), form);
    if (result && sameForAll) {
      result = await act(() => orgApi.put("/rotation/planned-yield", { season: body.season, crop: body.crop, name: body.name, plannedYield: planned, plannedUnit: f.plannedUnit }), t("crops.plannedAllSaved"));
    }
    setBusy(false);
    if (result) onClose();
  };

  const fieldArea = land.data?.find((l) => l.assetId === f.fieldId)?.areaHa ?? null;
  const cropArea = parseNumber(f.areaHa) ?? fieldArea;
  const perHa = parseNumber(f.plannedYield);
  const unitLabel = t(`yieldUnit.${f.plannedUnit}`);
  const plannedHint = perHa !== null && perHa > 0 && cropArea ? t("crops.plannedTotal", { value: `${fmt.number(Math.round(perHa * cropArea * 100) / 100)} ${unitLabel}`, area: fmt.ha(cropArea) }) : t("crops.plannedHint");

  const remove = async () => {
    if (!crop) return;
    if (!(await confirm({ title: t("crops.deleteTitle"), message: t("crops.deleteText", { crop: cropName(t, crop), season: crop.season }), confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/crops/:id", { id: crop.id }))) onClose();
  };

  return (
    <Modal
      open
      onTop={onTop}
      onClose={onClose}
      onSubmit={submit}
      title={crop ? t("crops.edit") : t("crops.set")}
      footer={
        <>
          {crop && can("fieldwork.manage") && crop.recordCount === 0 && (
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
        <Field label={t("treatment.field")} error={form.of("fieldId")}>
          <Select {...bind("fieldId")} disabled={!!crop}>
            <option value="">—</option>
            {fields.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
            {crop && !fields.some((a) => a.id === crop.fieldId) && <option value={crop.fieldId}>{crop.fieldName}</option>}
          </Select>
        </Field>
        <Field label={t("crops.season")} hint={t("crops.seasonHint")} error={form.of("season")}>
          <Select {...bind("season")}>
            {seasonChoices([crop?.season, preset?.season]).map((y) => (
              <option key={y} value={y}>
                {t("fieldwork.season", { year: y })}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t("crops.crop")} error={form.of("crop")} hint={cropEppoCodes[f.crop] ? t("crops.eppo", { code: cropEppoCodes[f.crop]! }) : undefined}>
          <Select {...bind("crop")}>
            {codes.map((c) => (
              <option key={c} value={c}>
                {t(`crop.${c}`)}
              </option>
            ))}
            <option value="other">{t("crop.other")}</option>
          </Select>
        </Field>
        <Field label={t("crops.name")} error={form.of("name")}>
          <Input {...bind("name")} maxLength={80} placeholder={f.crop === "other" ? t("crops.namePlaceholder") : undefined} />
        </Field>
        <Field label={t("crops.variety")} error={form.of("variety")}>
          <Input {...bind("variety")} maxLength={80} />
        </Field>
        <Field label={t("crops.area")} hint={t("crops.areaHint")} error={form.of("areaHa")}>
          <Input {...bind("areaHa")} inputMode="decimal" />
        </Field>
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-semibold">{t("crops.role")}</p>
          <Segmented label={t("crops.role")} value={f.role} onChange={(role) => setF((p) => ({ ...p, role }))} options={cropRoles.map((r) => ({ value: r, label: t(`cropRole.${r}`) }))} className={`flex ${tapHeightOptions}`} />
        </div>
        <Field label={`${t("crops.plannedYield")} (${unitLabel}/ha)`} hint={plannedHint} error={form.of("plannedYield")}>
          <Input {...bind("plannedYield")} inputMode="decimal" />
        </Field>
        <Field label={t("yield.unit")}>
          <Select {...bind("plannedUnit")}>
            {yieldUnits.map((u) => (
              <option key={u} value={u}>
                {t(`yieldUnit.${u}`)}
              </option>
            ))}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Toggle checked={sameForAll} onChange={setSameForAll} label={t("crops.plannedAll", { crop: cropName(t, { crop: f.crop, name: f.name || null }), year: f.season })} hint={t("crops.plannedAllHint")} />
        </div>
        <Field label={t("treatment.notes")} className="sm:col-span-2" error={form.of("notes")}>
          <Textarea {...bind("notes")} rows={2} />
        </Field>
        {crop && crop.recordCount > 0 && <p className="text-sm text-muted sm:col-span-2">{t("err.crop_in_use")}</p>}
      </div>
    </Modal>
  );
}
