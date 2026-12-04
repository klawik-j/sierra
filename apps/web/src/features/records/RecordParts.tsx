import { ArrowLeft, Download, FileJson, FileSpreadsheet, FileText, Wrench } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { canEditFieldRecord, recordGapSeverity, type ProtectionRowDto, type RecordGap } from "@sierra/shared";
import { Badge, Button, cx, Input, Select, tapHeight } from "../../core/ui";
import { useForms } from "../../core/forms";
import { todayStr } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { errorText, useOrgApi } from "../../core/queries";
import { useToast } from "../../core/toast";
import { periodChoices, type RecordPeriod } from "./period";
import type { RecordFormat } from "./useRecordFiles";

export function BackLink() {
  const t = useT();
  return (
    <Link to="/records" className="-ml-1 mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-control px-1 text-sm font-bold text-muted hover:text-fg max-lg:min-h-tap">
      <ArrowLeft size={17} aria-hidden />
      {t("nav.records")}
    </Link>
  );
}

/** A calendar year, a season, or days of one's own choosing. */
export function PeriodPicker({ value, onChange, className }: { value: RecordPeriod; onChange: (p: RecordPeriod) => void; className?: string }) {
  const t = useT();
  const today = todayStr();
  const choices = periodChoices(today);
  const [custom, setCustom] = useState(value.key === "custom");
  const from = value.from ?? choices[0]!.from!;
  const to = value.to ?? choices[0]!.to!;
  return (
    <div className={cx("flex flex-wrap items-center gap-2", className)}>
      <Select
        aria-label={t("rec.period")}
        value={custom ? "custom" : value.key}
        className="w-auto min-w-44"
        onChange={(e) => {
          if (e.target.value === "custom") {
            setCustom(true);
            onChange({ key: "custom", from, to, season: null });
            return;
          }
          setCustom(false);
          const picked = choices.find((c) => c.key === e.target.value);
          if (picked) onChange(picked);
        }}
      >
        {!choices.some((c) => c.key === value.key) && value.key !== "custom" && <option value={value.key}>{periodLabel(t, value)}</option>}
        {choices.map((c) => (
          <option key={c.key} value={c.key}>
            {periodLabel(t, c)}
          </option>
        ))}
        <option value="custom">{t("rec.periodCustom")}</option>
      </Select>
      {custom && (
        <>
          <Input type="date" aria-label={t("rec.from")} className="w-auto" value={from} max={to} onChange={(e) => e.target.value && e.target.value <= to && onChange({ key: "custom", from: e.target.value, to, season: null })} />
          <span aria-hidden className="text-muted">
            –
          </span>
          <Input type="date" aria-label={t("rec.to")} className="w-auto" value={to} min={from} onChange={(e) => e.target.value && e.target.value >= from && onChange({ key: "custom", from, to: e.target.value, season: null })} />
        </>
      )}
    </div>
  );
}

export function periodLabel(t: ReturnType<typeof useT>, p: RecordPeriod) {
  if (p.season !== null) return t("rec.periodSeasonShort", { year: p.season });
  if (p.key.startsWith("year:")) return t("rec.periodYear", { year: p.key.slice(5) });
  return t("rec.periodCustom");
}

const formatIcons: Record<RecordFormat, ReactNode> = {
  pdf: <FileText size={18} aria-hidden />,
  xlsx: <FileSpreadsheet size={18} aria-hidden />,
  csv: <Download size={18} aria-hidden />,
  json: <FileJson size={18} aria-hidden />,
};

/** One button per format; the first is the main one. A button shows it is busy while its file is made. */
export function DownloadButtons({ formats, onDownload, disabled }: { formats: RecordFormat[]; onDownload: (f: RecordFormat) => Promise<void> | void; disabled?: boolean }) {
  const t = useT();
  const [busy, setBusy] = useState<RecordFormat | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {formats.map((f, i) => (
        <Button
          key={f}
          variant={i === 0 ? "primary" : "secondary"}
          icon={formatIcons[f]}
          busy={busy === f}
          disabled={disabled || (busy !== null && busy !== f)}
          aria-label={t("rec.download", { format: f.toUpperCase() })}
          onClick={async () => {
            setBusy(f);
            setFailed(false);
            try {
              await onDownload(f);
            } catch {
              setFailed(true);
            }
            setBusy(null);
          }}
        >
          {f.toUpperCase()}
        </Button>
      ))}
      {failed && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {t("rec.downloadFailed")}
        </p>
      )}
    </div>
  );
}

export function GapBadge({ gap }: { gap: RecordGap }) {
  const t = useT();
  return <Badge tone={recordGapSeverity[gap] === "missing" ? "danger" : "muted"}>{t(`recUi.gap.${gap}`)}</Badge>;
}

/** Items the treatment form fills in. */
const treatmentGaps: readonly RecordGap[] = ["product", "startTime", "crop", "bbch", "reason"];

/** Ways to fill in what a line lacks: the treatment form, the product's page, the field's page. */
export function FixActions({ row }: { row: ProtectionRowDto }) {
  const t = useT();
  const { actor } = useOrg();
  const forms = useForms();
  const orgApi = useOrgApi();
  const toast = useToast();
  const [opening, setOpening] = useState(false);
  const links: ReactNode[] = [];
  const cls = cx(tapHeight, "inline-flex min-h-9 items-center gap-1.5 rounded-control px-2.5 text-sm font-bold text-primary-ink hover:bg-primary-soft");
  if (row.gaps.some((g) => treatmentGaps.includes(g)) && canEditFieldRecord(actor, row.createdBy))
    links.push(
      <Button
        key="treatment"
        size="sm"
        variant="soft"
        className={tapHeight}
        busy={opening}
        icon={<Wrench size={15} aria-hidden />}
        onClick={async () => {
          setOpening(true);
          try {
            const list = await orgApi.get("/treatments", { fieldId: row.fieldId, season: String(row.season) });
            const treatment = list.find((x) => x.id === row.treatmentId);
            if (treatment) forms.open({ kind: "treatment", treatment });
          } catch (err) {
            toast.push(errorText(t, err), "error");
          }
          setOpening(false);
        }}
      >
        {t("recUi.fixTreatment")}
      </Button>,
    );
  if (row.gaps.includes("registrationNo") && row.productId)
    links.push(
      <Link key="product" to={`/products/${row.productId}`} className={cls}>
        {t("recUi.fixProduct")}
      </Link>,
    );
  if (row.gaps.includes("location") && !row.fieldDeleted)
    links.push(
      <Link key="field" to={`/assets/${row.fieldId}`} className={cls}>
        {t("recUi.fixField")}
      </Link>,
    );
  return links.length ? <div className="flex flex-wrap items-center gap-1.5">{links}</div> : null;
}
