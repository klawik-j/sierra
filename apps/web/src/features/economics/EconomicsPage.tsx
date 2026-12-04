import { Download, Lock, Plus } from "lucide-react";
import { useSearchParams } from "react-router";
import { Button, EmptyState, PageHeader, Segmented, Select, tapHeightOptions } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { currentSeason, seasonChoices } from "../fieldwork";
import { download, reportCsv } from "./exportCsv";
import { InvoicesView } from "../ksef";
import { EntriesView, PurchasesView } from "./Lists";
import { useReport } from "./queries";
import { ReportView, type ReportBy } from "./ReportView";

const views = ["report", "purchases", "costs", "revenues", "invoices"] as const;
type View = (typeof views)[number];

/** `/economics`: what each field and crop earned or lost in a season, and the purchases, costs and revenues behind it. Owners and admins only. */
export function EconomicsPage() {
  const t = useT();
  const { locale } = useLocale();
  const { can } = useOrg();
  const forms = useForms();
  const [params, setParams] = useSearchParams();
  const season = Number(params.get("season")) || currentSeason();
  const view: View = (views as readonly string[]).includes(params.get("view") ?? "") ? (params.get("view") as View) : "report";
  const by: ReportBy = params.get("by") === "crops" ? "crops" : "fields";
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };
  const allowed = can("economics.manage");
  const report = useReport(season, view === "report");

  if (!allowed) return <EmptyState icon={<Lock size={22} aria-hidden />} title={t("economics.noAccess")} text={t("economics.noAccessText")} />;

  const exportCsv = () => report.data && download(`${t("economics.fileName")}-${season}-${t(`economics.by.${by}`).toLowerCase()}.csv`, reportCsv(report.data, by, t, locale));
  const add = {
    report: null,
    purchases: { label: t("economics.purchaseNew"), open: () => forms.open({ kind: "purchase" }) },
    costs: { label: t("economics.costNew"), open: () => forms.open({ kind: "cost", preset: { season } }) },
    revenues: { label: t("economics.revenueNew"), open: () => forms.open({ kind: "revenue", preset: { season } }) },
    invoices: null,
  }[view];

  return (
    <>
      <PageHeader
        title={t("nav.economics")}
        subtitle={t("economics.subtitle")}
        actions={
          <>
            {view === "report" && (
              <Button icon={<Download size={18} aria-hidden />} onClick={exportCsv} disabled={!report.data}>
                {t("economics.export")}
              </Button>
            )}
            {add && (
              <Button variant="primary" icon={<Plus size={19} strokeWidth={2.5} aria-hidden />} onClick={add.open}>
                {add.label}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {view !== "purchases" && view !== "invoices" && (
          <Select value={season} onChange={(e) => set("season", e.target.value)} aria-label={t("crops.season")} className="w-auto min-w-40">
            {seasonChoices([season]).map((y) => (
              <option key={y} value={y}>
                {t("fieldwork.season", { year: y })}
              </option>
            ))}
          </Select>
        )}
        <Segmented className={tapHeightOptions} label={t("nav.economics")} value={view} onChange={(v) => set("view", v)} options={views.map((v) => ({ value: v, label: t(`economics.tab.${v}`) }))} />
      </div>
      {view === "report" ? <ReportView season={season} by={by} onBy={(b) => set("by", b)} /> : view === "purchases" ? <PurchasesView /> : view === "invoices" ? <InvoicesView /> : <EntriesView kind={view} season={season} />}
    </>
  );
}
