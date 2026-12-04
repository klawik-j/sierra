import { CircleCheck, ShieldCheck, TriangleAlert } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router";
import { locationText, recordGaps, recordGapSeverity, recordSummary, rowComplete, type ProtectionRowDto } from "@sierra/shared";
import { Card, Chip, cx, EmptyState, PageHeader, PageLoader, Toggle } from "../../core/ui";
import { todayStr, useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { decimal, lpisLabel, rowCrop } from "./protection";
import { periodFromParams, periodParams, type RecordPeriod } from "./period";
import { useProtectionRecord } from "./queries";
import { BackLink, DownloadButtons, FixActions, GapBadge, PeriodPicker } from "./RecordParts";
import { preloadPdf, useRecordFiles } from "./useRecordFiles";

/** `/records/protection`: the plant protection record of a period, checked for completeness, then downloaded. */
export function ProtectionRecordPage() {
  const t = useT();
  const { org } = useOrg();
  const [params, setParams] = useSearchParams();
  const period = periodFromParams(params, todayStr());
  const record = useProtectionRecord(period);
  const files = useRecordFiles();
  const chosen = (params.get("fields") ?? "").split(",").filter(Boolean);
  const onlyMissing = params.get("missing") === "1";
  useEffect(preloadPdf, []);

  const update = (next: { period?: RecordPeriod; fields?: string[]; missing?: boolean }) => {
    const p = new URLSearchParams(periodParams(next.period ?? period));
    const fields = next.fields ?? picked;
    if (fields.length) p.set("fields", fields.join(","));
    if (next.missing ?? onlyMissing) p.set("missing", "1");
    setParams(p, { replace: true });
  };

  const all = record.data?.rows;
  const fields = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; deleted: boolean }>();
    for (const r of all ?? []) seen.set(r.fieldId, { id: r.fieldId, name: r.fieldName, deleted: r.fieldDeleted });
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [all]);
  // Fields picked for another period may have no lines in this one: they do not filter it.
  const picked = chosen.filter((id) => fields.some((f) => f.id === id));
  const rows = (all ?? []).filter((r) => !picked.length || picked.includes(r.fieldId));
  const summary = recordSummary(rows);
  const shown = onlyMissing ? rows.filter((r) => !rowComplete(r)) : rows;

  return (
    <div className="max-w-content">
      <BackLink />
      <PageHeader title={t("rec.title")} subtitle={t("recUi.protection.subtitle", { farm: org.name })} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <PeriodPicker value={period} onChange={(p) => update({ period: p, fields: [] })} />
      </div>
      {fields.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label={t("recUi.fields")}>
          <Chip className="max-lg:min-h-tap" active={!picked.length} onClick={() => update({ fields: [] })}>
            {t("recUi.allFields")}
          </Chip>
          {fields.map((f) => (
            <Chip key={f.id} className="max-lg:min-h-tap" active={picked.includes(f.id)} onClick={() => update({ fields: picked.includes(f.id) ? picked.filter((x) => x !== f.id) : [...picked, f.id] })}>
              {f.name}
              {f.deleted && <span className="font-normal opacity-75">· {t("recUi.deleted")}</span>}
            </Chip>
          ))}
        </div>
      )}

      {!record.data ? (
        <PageLoader />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          <Card className={cx("p-4 sm:p-5", summary.incomplete ? "border-warn/40" : "border-primary/30")}>
            <div className="flex flex-wrap items-start gap-3">
              <span className={cx("flex size-11 shrink-0 items-center justify-center rounded-control", summary.incomplete ? "bg-warn-soft text-warn" : "bg-primary-soft text-primary-ink")}>
                {summary.incomplete ? <TriangleAlert size={22} aria-hidden /> : rows.length ? <CircleCheck size={22} aria-hidden /> : <ShieldCheck size={22} aria-hidden />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-extrabold leading-tight" role="status">
                  {!rows.length ? t("recUi.none") : summary.incomplete ? t("recUi.incomplete", { n: summary.incomplete }) : t("recUi.complete")}
                </p>
                <p className="mt-0.5 text-sm text-muted">{t("recUi.counts", { rows: summary.rows, treatments: summary.treatments, fields: summary.fields })}</p>
                {summary.incomplete > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={t("recUi.missingItems")}>
                    {recordGaps
                      .filter((g) => summary.gaps[g] && recordGapSeverity[g] === "missing")
                      .map((g) => (
                        <li key={g} className="inline-flex items-center gap-1.5 rounded-tag bg-danger-soft px-2 py-1 text-xs font-bold text-danger">
                          {t(`recUi.gap.${g}`)} <span className="rounded-full bg-surface/70 px-1.5">{summary.gaps[g]}</span>
                        </li>
                      ))}
                  </ul>
                )}
              </div>
              {summary.incomplete > 0 && (
                <div className="w-full sm:w-auto">
                  <Toggle checked={onlyMissing} onChange={(v) => update({ missing: v })} label={t("recUi.onlyMissing")} />
                </div>
              )}
            </div>
          </Card>

          <Card className="flex flex-wrap items-center gap-3 p-4 sm:p-5">
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-bold">{t("recUi.downloadTitle")}</p>
              <p className="text-sm text-muted">{t("recUi.downloadHint")}</p>
            </div>
            <DownloadButtons formats={["pdf", "xlsx", "csv", "json"]} onDownload={(f) => files.protection(f, { ...record.data!, rows }, period)} />
          </Card>

          {!rows.length ? <EmptyState icon={<ShieldCheck size={22} aria-hidden />} title={t("recUi.none")} text={t("recUi.noneText")} /> : <RecordPreview rows={shown} numbers={new Map(rows.map((r, i) => [r, i + 1]))} />}
        </div>
      )}
    </div>
  );
}

/** The lines as the document has them: a table on a desktop, a card per line on a phone. Missing items are tinted. */
function RecordPreview({ rows, numbers }: { rows: ProtectionRowDto[]; numbers: Map<ProtectionRowDto, number> }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const miss = (r: ProtectionRowDto, ...gaps: string[]) => (r.gaps.some((g) => gaps.includes(g)) ? "bg-danger-soft/70" : "");
  const dash = <span className="text-muted">—</span>;
  const dose = (r: ProtectionRowDto) => (r.dose === null ? null : `${decimal(r.dose, locale)} ${r.unit ? t(`unit.${r.unit}`) : ""}/ha`);
  return (
    <>
      <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-raise lg:block">
        <table className="w-full border-collapse text-left text-[0.8125rem]">
          <caption className="sr-only">{t("rec.title")}</caption>
          <thead className="bg-primary text-on-primary">
            <tr>
              {[t("rec.pdf.no"), t("rec.pdf.when"), t("rec.pdf.where"), t("rec.pdf.crop"), "BBCH", t("rec.pdf.product"), t("rec.pdf.dose"), t("rec.pdf.area"), t("rec.col.reason"), t("rec.col.performer"), t("recUi.gaps")].map((h) => (
                <th key={h} scope="col" className="px-2.5 py-2 align-bottom text-xs font-bold">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.treatmentId}-${r.productId}`} className="border-t border-line align-top even:bg-surface-2/60">
                <td className="px-2.5 py-2 tabular-nums text-muted">{numbers.get(r)}</td>
                <td className={cx("whitespace-nowrap px-2.5 py-2", miss(r, "startTime"))}>
                  {fmt.day(r.date)}
                  <span className="block text-muted">{r.startTime ?? dash}</span>
                </td>
                <td className={cx("px-2.5 py-2", miss(r, "location"))}>
                  <span className="font-semibold">{r.fieldName}</span>
                  {r.fieldDeleted && <span className="text-muted"> · {t("recUi.deleted")}</span>}
                  <span className="block max-w-64 text-xs text-muted">{locationText(r, lpisLabel(t)) || dash}</span>
                </td>
                <td className={cx("px-2.5 py-2", miss(r, "crop"))}>
                  {rowCrop(t, r) || dash}
                  <span className="block text-xs text-muted">{r.eppoCode ?? (r.crop ? t("recUi.noEppo") : "")}</span>
                </td>
                <td className={cx("px-2.5 py-2 tabular-nums", miss(r, "bbch"))}>{r.bbch ?? dash}</td>
                <td className={cx("px-2.5 py-2", miss(r, "product", "registrationNo"))}>
                  {r.productName ?? dash}
                  {r.productId && <span className="block text-xs text-muted">{r.registrationNo ? `${t("rec.pdf.regNo")} ${r.registrationNo}` : t("recUi.gap.registrationNo")}</span>}
                </td>
                <td className="whitespace-nowrap px-2.5 py-2 tabular-nums">{dose(r) ?? dash}</td>
                <td className="whitespace-nowrap px-2.5 py-2 tabular-nums">{fmt.ha(r.areaHa)}</td>
                <td className={cx("max-w-56 px-2.5 py-2", miss(r, "reason"))}>{r.reason ?? dash}</td>
                <td className="px-2.5 py-2">{r.performedByName ?? dash}</td>
                <td className="px-2.5 py-2">
                  <div className="flex flex-wrap gap-1">{r.gaps.length ? r.gaps.map((g) => <GapBadge key={g} gap={g} />) : <CircleCheck size={17} className="text-primary" aria-label={t("recUi.lineComplete")} />}</div>
                  <div className="mt-1">
                    <FixActions row={r} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ol className="grid grid-cols-1 gap-3 lg:hidden" aria-label={t("rec.title")}>
        {rows.map((r) => (
          <li key={`${r.treatmentId}-${r.productId}`}>
            <Card className={cx("p-4", !rowComplete(r) && "border-danger/30")}>
              <div className="flex items-baseline gap-2">
                <span className="text-sm tabular-nums text-muted">{numbers.get(r)}.</span>
                <span className="font-bold">
                  {fmt.day(r.date)}
                  {r.startTime && <span className="font-semibold text-muted"> · {r.startTime}</span>}
                </span>
                <span className="ml-auto truncate text-sm font-semibold">{r.fieldName}</span>
              </div>
              <p className="mt-1.5 text-[0.9375rem] font-bold">
                {r.productName ?? <span className="text-danger">{t("recUi.gap.product")}</span>}
                {r.registrationNo && <span className="font-normal text-muted"> · {r.registrationNo}</span>}
              </p>
              <dl className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
                <dt className="text-muted">{t("rec.pdf.crop")}</dt>
                <dd>{[rowCrop(t, r), r.eppoCode, r.bbch !== null ? `BBCH ${r.bbch}` : ""].filter(Boolean).join(" · ") || "—"}</dd>
                <dt className="text-muted">{t("rec.pdf.dose")}</dt>
                <dd>{[dose(r), fmt.ha(r.areaHa)].filter(Boolean).join(" · ")}</dd>
                <dt className="text-muted">{t("rec.col.reason")}</dt>
                <dd>{r.reason ?? "—"}</dd>
                <dt className="text-muted">{t("rec.pdf.where")}</dt>
                <dd className="break-words">{locationText(r, lpisLabel(t)) || "—"}</dd>
                {r.performedByName && (
                  <>
                    <dt className="text-muted">{t("rec.col.performer")}</dt>
                    <dd>{r.performedByName}</dd>
                  </>
                )}
              </dl>
              {r.gaps.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
                  {r.gaps.map((g) => (
                    <GapBadge key={g} gap={g} />
                  ))}
                  <div className="w-full">
                    <FixActions row={r} />
                  </div>
                </div>
              )}
            </Card>
          </li>
        ))}
      </ol>
    </>
  );
}
