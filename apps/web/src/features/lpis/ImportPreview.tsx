import { AlertTriangle, ArrowLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cropCodes, type CropCode, type LpisAction, type LpisPreviewDto, type LpisPreviewParcelDto } from "@sierra/shared";
import { Badge, Button, Card, cx, Field, Input, PageHeader, Segmented, Select, tapHeightOptions, Toggle } from "../../core/ui";
import { useFmt } from "../../core/format";
import { label, useLocale, useT, type TFn } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useAssets } from "../assets";
import { LandMap, useFields, type MapShape } from "../fields";
import { cropName, useCrops } from "../fieldwork";
import { LpisLetter } from "./parts";
import { changeChoice, choiceProblem, cropMismatch, fieldOptions, importInput, importSummary, initialChoices, mainCrops, type Choices, type RowChoice } from "./plan";

const ACTION_COLORS: Record<LpisAction, string> = { field: "#22c55e", create: "#38bdf8", skip: "#9ca3af" };

const crop = (t: TFn, c: CropCode) => cropName(t, { crop: c, name: null });

/** The file read and matched: a decision per parcel, what changed since the last import, then the import. */
export function ImportPreview({ preview, file, onClose }: { preview: LpisPreviewDto; file: File; onClose: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const orgApi = useOrgApi();
  const act = useAct();
  const season = preview.season;
  const crops = useCrops({ season });
  const fields = useFields();
  const assets = useAssets();
  const main = useMemo(() => mainCrops(crops.data ?? [], season), [crops.data, season]);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = useRef(new Map<string, HTMLLIElement>());

  useEffect(() => {
    if (!choices && crops.data) setChoices(initialChoices(preview, main));
  }, [choices, crops.data, preview, main]);

  const farmFields = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "field").map((a) => ({ id: a.id, name: a.name })), [assets.data]);
  const shapes = useMemo(() => {
    const out: MapShape[] = [];
    for (const f of fields.data ?? []) if (f.boundary) out.push({ id: `field:${f.assetId}`, geometry: f.boundary, tone: "field", label: farmFields.find((a) => a.id === f.assetId)?.name });
    for (const p of preview.parcels) if (p.geometry) out.push({ id: p.designation, geometry: p.geometry, tone: "lpis", label: p.designation, color: ACTION_COLORS[choices?.[p.designation]?.action ?? "skip"] });
    return out;
  }, [fields.data, farmFields, preview.parcels, choices]);

  if (!choices) return null;
  const summary = importSummary(preview, choices);
  const pick = (designation: string) => {
    setSelected(designation);
    rows.current.get(designation)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  const submit = async () => {
    setBusy(true);
    const form = new FormData();
    form.append("data", JSON.stringify(importInput(season, preview, choices)));
    form.append("file", file);
    const done = await act(() => orgApi.postForm("/lpis/import", form), t("lpis.done", { year: season }));
    setBusy(false);
    if (done) onClose();
  };
  const summaryText = [summary.link && t("lpis.summary.link", { n: summary.link }), summary.create && t("lpis.summary.create", { n: summary.create }), summary.skip && t("lpis.summary.skip", { n: summary.skip }), summary.remove && t("lpis.summary.remove", { n: summary.remove }), summary.crops && t("lpis.summary.crops", { n: summary.crops })].filter(Boolean).join(" · ");
  const confirm = (
    <Card className="grid grid-cols-1 gap-3 p-4">
      <p className="font-semibold">{summaryText}</p>
      {summary.problems > 0 && <p className="text-sm font-semibold text-danger">{t("lpis.summary.problems", { n: summary.problems })}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" busy={busy} disabled={summary.problems > 0} onClick={submit}>
          {t("lpis.confirm")}
        </Button>
      </div>
    </Card>
  );

  return (
    <>
      <button type="button" onClick={onClose} className="-ml-1 mb-3 inline-flex min-h-tap items-center gap-1.5 rounded-control px-1 text-sm font-bold text-muted hover:text-fg lg:min-h-9">
        <ArrowLeft size={17} aria-hidden />
        {t("lpis.title")}
      </button>
      <PageHeader title={t("lpis.preview.title", { year: season })} subtitle={[preview.fileName, t("lpis.parcelCount", { n: preview.parcels.length }), t("lpis.preview.crs", { crs: preview.crs }), preview.farmNumber && t("lpis.farmNumber", { number: preview.farmNumber })].filter(Boolean).join(" · ")} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <div className="min-w-0 lg:sticky lg:top-8 lg:order-2">
          <LandMap shapes={shapes} fitKey={preview.fileName} fitIds={preview.parcels.filter((p) => p.geometry).map((p) => p.designation)} selectedId={selected} onShapeClick={(id) => !id.startsWith("field:") && pick(id)} interaction="page" className="h-72 sm:h-96 lg:h-[calc(100dvh-14rem)]" />
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted" aria-label={t("lpis.mapLabel")}>
            {(["field", "create", "skip"] as const).map((a) => (
              <span key={a} className="inline-flex items-center gap-1.5">
                <span className="size-3 rounded-sm border-2 border-dashed" style={{ borderColor: ACTION_COLORS[a], background: `${ACTION_COLORS[a]}33` }} aria-hidden />
                {t(`lpis.legend.${a}`)}
              </span>
            ))}
          </p>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-3 lg:order-1">
          {(preview.warnings.length > 0 || (preview.yearHint && preview.yearHint !== season) || preview.previous) && (
            <Card className="grid grid-cols-1 gap-1.5 p-4 text-sm">
              {preview.yearHint && preview.yearHint !== season && <Notice warn text={t("lpis.preview.yearHint", { hint: preview.yearHint, year: season })} />}
              {preview.previous && <Notice text={t("lpis.preview.previous", { date: fmt.dateTime(preview.previous.importedAt) })} />}
              {preview.warnings.map((w) => (
                <Notice key={w} warn text={t(`lpis.warning.${w}`)} />
              ))}
            </Card>
          )}
          <ul className="grid grid-cols-1 gap-3">
            {preview.parcels.map((p) => (
              <li
                key={p.designation}
                ref={(el) => {
                  if (el) rows.current.set(p.designation, el);
                }}
              >
                <ParcelChoice
                  parcel={p}
                  choice={choices[p.designation]!}
                  season={season}
                  fields={farmFields}
                  main={main}
                  active={selected === p.designation}
                  onFocus={() => setSelected(p.designation)}
                  onChange={(patch) => setChoices((all) => ({ ...all!, [p.designation]: changeChoice(p, all![p.designation]!, patch, main) }))}
                />
              </li>
            ))}
          </ul>
          {preview.removed.length > 0 && (
            <Card className="p-4">
              <p className="font-bold">{t("lpis.removed.title")}</p>
              <ul className="mt-2 grid grid-cols-1 gap-1.5">
                {preview.removed.map((r) => (
                  <li key={r.id} className="flex items-center gap-2.5 text-sm">
                    <LpisLetter designation={r.designation} />
                    <span className="min-w-0 flex-1 truncate">{[r.cropName ?? t("lpis.noCrop"), r.declaredAreaHa !== null && fmt.ha(r.declaredAreaHa), farmFields.find((f) => f.id === r.fieldId)?.name].filter(Boolean).join(" · ")}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {confirm}
        </div>
      </div>
    </>
  );
}

function Notice({ text, warn }: { text: string; warn?: boolean }) {
  return (
    <p className={cx("flex gap-2", warn ? "text-warn" : "text-muted")}>
      <AlertTriangle size={16} className={cx("mt-0.5 shrink-0", !warn && "hidden")} aria-hidden />
      <span>{text}</span>
    </p>
  );
}

/** One parcel of the file: what it declares, where it lies, and what the farmer decides for it. */
function ParcelChoice({
  parcel: p,
  choice: c,
  season,
  fields,
  main,
  active,
  onFocus,
  onChange,
}: {
  parcel: LpisPreviewParcelDto;
  choice: RowChoice;
  season: number;
  fields: { id: string; name: string }[];
  main: ReadonlyMap<string, CropCode[]>;
  active: boolean;
  onFocus: () => void;
  onChange: (patch: Partial<RowChoice>) => void;
}) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const best = p.overlaps[0];
  const problem = choiceProblem(p, c);
  const fieldCrops = c.action === "field" && c.fieldId ? main.get(c.fieldId) : undefined;
  const percent = (n: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(n);
  const statusTone = p.status === "new" ? "primary" : p.status === "changed" ? "warn" : "muted";
  return (
    <Card className={cx("grid grid-cols-1 gap-3 p-4 transition-[border-color]", active && "border-primary")} onFocus={onFocus} onMouseEnter={onFocus}>
      <div className="flex items-start gap-3">
        <LpisLetter designation={p.designation} className="mt-0.5 text-base" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">
            {p.cropName ?? t("lpis.noCrop")}
            {p.cropCode && <span className="font-semibold text-muted"> · {t("lpis.code", { code: p.cropCode })}</span>}
          </p>
          <p className="text-sm text-muted">{[p.declaredAreaHa !== null && t("lpis.declared", { area: fmt.ha(p.declaredAreaHa) }), p.areaHa !== null && t("lpis.measured", { area: fmt.ha(p.areaHa) })].filter(Boolean).join(" · ")}</p>
          {(p.payments.length > 0 || p.ecoSchemes.length > 0) && <p className="text-xs text-muted">{[p.payments.length > 0 && t("lpis.payments", { list: p.payments.join(", ") }), p.ecoSchemes.length > 0 && t("lpis.eco", { list: p.ecoSchemes.join(", ") })].filter(Boolean).join(" · ")}</p>}
        </div>
        <Badge tone={statusTone}>{t(`lpis.status.${p.status}`)}</Badge>
      </div>
      {p.changes.length > 0 && (
        <p className="text-sm">
          <span className="font-semibold text-warn">{t("lpis.changed", { list: p.changes.map((ch) => t(`lpis.change.${ch}`)).join(", ") })}</span>
          {p.before && <span className="text-muted"> · {t("lpis.before", { crop: p.before.cropName ?? t("lpis.noCrop"), area: p.before.declaredAreaHa !== null ? fmt.ha(p.before.declaredAreaHa) : "—" })}</span>}
        </p>
      )}
      <p className="text-sm text-muted">{best ? t("lpis.overlap", { parcelShare: percent(best.shareOfParcel), field: fields.find((f) => f.id === best.fieldId)?.name ?? "—", fieldShare: percent(best.shareOfField) }) : t("lpis.noOverlap")}</p>

      <Segmented
        label={t("lpis.actionLabel", { designation: p.designation })}
        value={c.action}
        onChange={(action) => onChange({ action, fieldId: action === "field" ? (c.fieldId ?? best?.fieldId ?? null) : c.fieldId })}
        options={(["field", "create", "skip"] as const).map((a) => ({ value: a, label: t(`lpis.action.${a}`) }))}
        className={cx("w-full [&>button]:flex-1", tapHeightOptions)}
      />
      {c.action === "field" && (
        <Field label={t("lpis.pickField")} error={problem === "pickField" ? t("lpis.problem.pickField") : undefined}>
          <Select value={c.fieldId ?? ""} onChange={(e) => onChange({ fieldId: e.target.value || null })}>
            <option value="">{t("lpis.pickFieldPlaceholder")}</option>
            {fieldOptions(p, fields).map((f) => (
              <option key={f.id} value={f.id}>
                {f.share !== null ? t("lpis.fieldShare", { name: f.name, share: percent(f.share) }) : f.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {c.action === "create" &&
        (problem === "noOutline" ? (
          <p className="text-sm font-semibold text-danger">
            {t("lpis.problem.noOutline")}
            {p.problem && ` (${t(`err.${p.problem}`)})`}
          </p>
        ) : (
          <Field label={t("lpis.newName")} error={problem === "name" ? t("lpis.problem.name") : undefined}>
            <Input value={c.name} maxLength={120} onChange={(e) => onChange({ name: e.target.value })} />
          </Field>
        ))}
      {c.action !== "skip" && (
        <div className="grid grid-cols-1 gap-2">
          <Field label={t("lpis.sierraCrop")}>
            <Select value={c.crop ?? ""} onChange={(e) => onChange({ crop: (e.target.value || null) as CropCode | null })}>
              <option value="">{t("lpis.cropUnknown")}</option>
              {cropCodes.map((code) => (
                <option key={code} value={code}>
                  {label(t, "crop", code)}
                </option>
              ))}
            </Select>
          </Field>
          {fieldCrops?.length ? (
            <p className={cx("text-sm", cropMismatch(c.crop, fieldCrops) ? "font-semibold text-warn" : "text-muted")}>
              {cropMismatch(c.crop, fieldCrops) ? t("lpis.cropMismatch", { crop: fieldCrops.map((x) => crop(t, x)).join(", ") }) : t("lpis.fieldHasCrop", { year: season, crop: fieldCrops.map((x) => crop(t, x)).join(", ") })}
            </p>
          ) : (
            (c.crop || p.cropName) && <Toggle checked={c.setCrop} onChange={(setCrop) => onChange({ setCrop })} label={t("lpis.setCrop", { year: season })} hint={!c.crop || c.crop === "other" ? t("lpis.setCropOther", { name: p.cropName ?? "" }) : undefined} />
          )}
        </div>
      )}
    </Card>
  );
}

