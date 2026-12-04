import { ArrowRight, CircleCheck, ClipboardList, Map as MapIcon, ShieldCheck, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { recordSummary } from "@sierra/shared";
import { buttonClass, Card, PageHeader, Select, Skeleton } from "../../core/ui";
import { todayStr } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrgQuery } from "../../core/queries";
import { useAssets } from "../assets";
import { currentSeason, seasonChoices } from "../fieldwork";
import { periodChoices, periodParams } from "./period";
import { useProtectionRecord } from "./queries";
import { PeriodPicker } from "./RecordParts";

function DocCard({ icon, title, text, children, to, open }: { icon: ReactNode; title: string; text: string; children: ReactNode; to: string; open: string }) {
  return (
    <Card className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary-ink">{icon}</span>
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold leading-tight">{title}</h2>
          <p className="mt-1 text-sm text-muted">{text}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3">{children}</div>
      <Link to={to} className={buttonClass({ variant: "primary", className: "mt-auto w-full" })}>
        {open}
        <ArrowRight size={18} aria-hidden />
      </Link>
    </Card>
  );
}

/** `/records`: the documents made from the farm's records, each with what it covers and how complete it is. */
export function RecordsPage() {
  const t = useT();
  const [period, setPeriod] = useState(() => periodChoices(todayStr())[0]!);
  const record = useProtectionRecord(period);
  const summary = record.data ? recordSummary(record.data.rows) : null;
  const fields = (useAssets().data ?? []).filter((a) => a.kind === "field");
  const [picked, setFieldId] = useState("");
  const fieldId = fields.some((f) => f.id === picked) ? picked : (fields[0]?.id ?? "");
  const [cardSeason, setCardSeason] = useState(currentSeason());
  const [listSeason, setListSeason] = useState(currentSeason());
  const seasonTreatments = useOrgQuery("/treatments", [{ season: String(listSeason) }]);
  const seasons = seasonChoices();

  return (
    <>
      <PageHeader title={t("recUi.hubTitle")} subtitle={t("recUi.hubSubtitle")} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <DocCard icon={<ShieldCheck size={22} aria-hidden />} title={t("rec.title")} text={t("recUi.protection.text")} to={`/records/protection?${new URLSearchParams(periodParams(period))}`} open={t("recUi.protection.open")}>
          <PeriodPicker value={period} onChange={setPeriod} />
          {!summary ? (
            <Skeleton className="h-14" />
          ) : (
            <div className={`flex items-center gap-3 rounded-control px-3 py-2.5 ${summary.incomplete ? "bg-warn-soft text-warn" : "bg-primary-soft text-primary-ink"}`} role="status">
              {summary.incomplete ? <TriangleAlert size={20} aria-hidden /> : <CircleCheck size={20} aria-hidden />}
              <div className="text-sm">
                <p className="font-bold">{!summary.rows ? t("recUi.none") : summary.incomplete ? t("recUi.incomplete", { n: summary.incomplete }) : t("recUi.complete")}</p>
                <p className="opacity-90">{t("recUi.lines", { n: summary.rows })}</p>
              </div>
            </div>
          )}
        </DocCard>

        <DocCard icon={<MapIcon size={22} aria-hidden />} title={t("card.title")} text={t("recUi.card.text")} to={fieldId ? `/records/fields/${fieldId}?season=${cardSeason}` : "/fields"} open={fieldId ? t("recUi.card.open") : t("recUi.card.noFields")}>
          <Select aria-label={t("card.field")} value={fieldId} onChange={(e) => setFieldId(e.target.value)} disabled={!fields.length}>
            {!fields.length && <option value="">{t("recUi.card.noFields")}</option>}
            {fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
          <Select aria-label={t("crops.season")} value={cardSeason} onChange={(e) => setCardSeason(Number(e.target.value))}>
            {seasons.map((y) => (
              <option key={y} value={y}>
                {t("fieldwork.season", { year: y })}
              </option>
            ))}
          </Select>
        </DocCard>

        <DocCard icon={<ClipboardList size={22} aria-hidden />} title={t("list.title")} text={t("recUi.list.text")} to={`/records/treatments?season=${listSeason}`} open={t("recUi.list.open")}>
          <Select aria-label={t("crops.season")} value={listSeason} onChange={(e) => setListSeason(Number(e.target.value))}>
            {seasons.map((y) => (
              <option key={y} value={y}>
                {t("fieldwork.season", { year: y })}
              </option>
            ))}
          </Select>
          <p className="text-sm text-muted" role="status">
            {seasonTreatments.data ? t("list.count", { n: seasonTreatments.data.length }) : "…"}
          </p>
        </DocCard>
      </div>
      <p className="mt-5 max-w-reading text-sm text-muted">{t("recUi.footnote")}</p>
    </>
  );
}
