import { CheckCircle2 } from "lucide-react";
import { useState } from "react";
import type { TreatmentCompleteInput, TreatmentDto } from "@sierra/shared";
import { Button, Field, Input, Modal, Select } from "../../core/ui";
import { todayStr, useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";
import { useProducts } from "../products";
import { inputNumber, parseNumber } from "./labels";
import { splitLine } from "./plan";
import { useCrops } from "./queries";
import { lineBody, newLine, TreatmentProducts, type Line } from "./TreatmentProducts";
import { TreatmentTotals } from "./TreatmentTargets";

/**
 * Marks a planned treatment (one field or a group) done: confirm the day and who did it, adjust the areas and doses to
 * what was really done, and for a spraying fill in what the record needs from the day itself (start time, BBCH stage).
 */
export function CompleteTreatment({ items, date: presetDate, performedBy: presetBy, onClose }: { items: TreatmentDto[]; date?: string; performedBy?: string; onClose: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const { user, activeMembers } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const products = useProducts();
  const cropList = useCrops();
  const first = items[0]!;
  const crops = items.flatMap((x) => cropList.data?.find((c) => c.id === x.cropId)?.crop ?? []);
  const spraying = first.kind === "spraying";
  const [busy, setBusy] = useState(false);
  const [date, setDate] = useState(presetDate ?? (first.date < todayStr() ? first.date : todayStr()));
  const [performedBy, setPerformedBy] = useState(presetBy ?? first.performedBy ?? user.id);
  const [areas, setAreas] = useState(() => new Map(items.map((x) => [x.id, inputNumber(x.areaHa, locale)])));
  const [lines, setLines] = useState<Line[]>(() => first.products.map((p) => newLine(p.productId, { dose: inputNumber(p.dose, locale) })));
  const [linesTouched, setLinesTouched] = useState(false);
  const [f, setF] = useState({ startTime: first.startTime ?? "", bbch: first.bbch?.toString() ?? "", water: inputNumber(first.waterLPerHa, locale) });
  const form = useFormErrors({ date: t("treatment.date"), areaHa: t("treatment.area"), products: t("treatment.products"), bbch: t("treatment.bbch"), waterLPerHa: t("treatment.water") });

  const areaOf = (x: TreatmentDto) => parseNumber(areas.get(x.id) ?? "");
  const total = items.reduce((sum, x) => sum + (areaOf(x) ?? 0), 0);
  const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
  // Untouched doses: each record keeps its own lines, the totals following a changed area.
  const lineInfo = (linesTouched ? lines.map((l) => ({ productId: l.productId, from: l.from, typed: parseNumber(l.from === "quantity" ? l.quantity : l.dose) })) : first.products.map((p) => ({ productId: p.productId, from: "dose" as const, typed: p.dose }))).map((l) => {
    const p = byId.get(l.productId);
    const split = linesTouched
      ? splitLine(
          l.from === "quantity" ? null : l.typed,
          l.from === "quantity" ? l.typed : null,
          items.map(areaOf),
        )
      : items.map((x) => {
          const own = x.products.find((q) => q.productId === l.productId);
          const a = areaOf(x);
          return own && a ? Math.round(own.dose * a * 1e6) / 1e6 : null;
        });
    return { name: p?.name ?? "…", unit: p ? t(`unit.${p.unit}`) : "", total: split.every((q) => q !== null) ? split.reduce((s: number, q) => s + q!, 0) : null };
  });

  const submit = async () => {
    const found: FieldErrors = {};
    if (!date) found.date = t("invalid.required");
    else if (date > todayStr()) found.date = t("plan.futureDone");
    if (items.some((x) => !(areaOf(x)! > 0))) found.areaHa = t("invalid.area");
    const sent = lines.map(lineBody);
    if (linesTouched && sent.some((l) => (l.dose ?? l.quantity ?? 0) <= 0)) found.products = t("invalid.number");
    const bbch = parseNumber(f.bbch);
    if (spraying && f.bbch.trim() && (bbch === null || !Number.isInteger(bbch) || bbch < 0 || bbch > 99)) found.bbch = t("invalid.value");
    const water = parseNumber(f.water);
    if (spraying && f.water.trim() && (water === null || water <= 0)) found.waterLPerHa = t("invalid.number");
    if (!form.check(found)) return;
    const body: TreatmentCompleteInput = {
      ids: items.map((x) => x.id),
      date,
      performedBy,
      areas: items.filter((x) => areas.get(x.id) !== inputNumber(x.areaHa, locale)).map((x) => ({ id: x.id, areaHa: areaOf(x)! })),
      ...(spraying ? { startTime: f.startTime || null, bbch, waterLPerHa: water } : {}),
      ...(linesTouched ? { products: sent } : {}),
    };
    setBusy(true);
    const ok = await act(() => orgApi.post("/treatments/complete", body), t("plan.doneSaved"), form);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      size="lg"
      title={t("plan.markDoneTitle", { kind: t(`treatmentKind.${first.kind}`) })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy} icon={<CheckCircle2 size={17} aria-hidden />}>
            {t("plan.saveDone")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <p className="text-sm text-muted sm:col-span-2">{t("plan.plannedFor", { date: fmt.day(first.date) })}</p>
        <Field label={t("treatment.date")} error={form.of("date")}>
          <Input type="date" value={date} max={todayStr()} onChange={(e) => (form.clear("date"), setDate(e.target.value))} />
        </Field>
        <Field label={t("treatment.performedBy")}>
          <Select value={performedBy} onChange={(e) => setPerformedBy(e.target.value)}>
            {activeMembers.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <fieldset className="grid gap-2 sm:col-span-2">
          <legend className="mb-1.5 text-sm font-bold">{t("plan.areas")}</legend>
          {form.of("areaHa") && (
            <p role="alert" className="text-sm font-semibold text-danger">
              {form.of("areaHa")}
            </p>
          )}
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {items.map((x) => (
              <li key={x.id} className="flex items-center gap-3 rounded-card border border-line bg-surface-2 px-3 py-2">
                <label htmlFor={`area-${x.id}`} className="min-w-0 flex-1 font-bold break-words">
                  {x.fieldName}
                </label>
                <Input
                  id={`area-${x.id}`}
                  inputMode="decimal"
                  className="w-24"
                  aria-label={t("plan.areaOf", { field: x.fieldName })}
                  value={areas.get(x.id) ?? ""}
                  onChange={(e) => {
                    form.clear("areaHa");
                    setAreas((m) => new Map(m).set(x.id, e.target.value));
                  }}
                />
                <span className="text-sm text-muted">ha</span>
              </li>
            ))}
          </ul>
        </fieldset>
        <div className="sm:col-span-2">
          <TreatmentProducts
            lines={lines}
            onChange={(next) => {
              form.clear("products");
              setLinesTouched(true);
              setLines(next);
            }}
            areaHa={total || null}
            kind={first.kind}
            products={products.data ?? []}
            crops={crops}
            date={date}
            error={form.of("products")}
          />
        </div>
        {spraying && (
          <fieldset className="grid grid-cols-1 gap-4 rounded-card border border-line p-3.5 sm:col-span-2 sm:grid-cols-3">
            <legend className="px-1 text-sm font-bold">{t("treatment.sprayRecord")}</legend>
            <Field label={t("treatment.startTime")}>
              <Input type="time" value={f.startTime} onChange={(e) => setF((p) => ({ ...p, startTime: e.target.value }))} />
            </Field>
            <Field label={t("treatment.bbch")} error={form.of("bbch")}>
              <Input inputMode="numeric" maxLength={2} value={f.bbch} onChange={(e) => (form.clear("bbch"), setF((p) => ({ ...p, bbch: e.target.value })))} />
            </Field>
            <Field label={t("treatment.water")} error={form.of("waterLPerHa")}>
              <Input inputMode="decimal" value={f.water} onChange={(e) => (form.clear("waterLPerHa"), setF((p) => ({ ...p, water: e.target.value })))} />
            </Field>
          </fieldset>
        )}
        <TreatmentTotals areaHa={total} lines={lineInfo} waterLPerHa={spraying ? parseNumber(f.water) : null} />
      </div>
    </Modal>
  );
}
