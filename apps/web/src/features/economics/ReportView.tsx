import { AlertTriangle, Info, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { costBases, type CostBasis, type CropDto, type EconomicsReportDto, type GapDto } from "@sierra/shared";
import { Badge, Button, buttonClass, Card, EmptyState, Modal, PageLoader, Section, Segmented, cx, tapHeight, tapHeightOptions } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useCrops } from "../fieldwork";
import { cropLabel, fieldLabel, useMoney } from "./labels";
import { useCosts, useReport, useRevenues } from "./queries";
import { BreakdownTable, ReportRow } from "./ReportRow";

export type ReportBy = "fields" | "crops";

/** The season's economics: totals, what is missing, and every field or crop with its result per hectare. */
export function ReportView({ season, by, onBy }: { season: number; by: ReportBy; onBy: (b: ReportBy) => void }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const report = useReport(season);
  const previous = useReport(season - 1);
  const costs = useCosts(season);
  const revenues = useRevenues(season);
  const crops = useCrops({ season });
  const [showTotals, setShowTotals] = useState(false);
  if (!report.data || !costs.data || !revenues.data) return <PageLoader />;
  const r = report.data;
  const rows = by === "fields" ? r.fields : r.crops;
  const prevRows = previous.data ? (by === "fields" ? previous.data.fields : previous.data.crops) : [];
  const u = r.unassigned;
  const hasUnassigned = u.revenue !== 0 || u.directTotal !== 0 || u.overheadTotal !== 0;
  const costTotal = r.totals.directTotal + r.totals.overheadTotal;

  return (
    <div className="grid gap-5">
      <BasisNote report={r} />
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat label={t("economics.revenue")} value={money.zl(r.totals.revenue)} hint={r.totals.estimate ? t("economics.inclEstimate", { value: money.zl(r.totals.estimate) }) : undefined} />
        <Stat label={t("economics.costs")} value={money.zl(costTotal)} hint={r.totals.unpriced ? t("economics.unpricedCount", { n: r.totals.unpriced }) : undefined} warn={r.totals.unpriced > 0} />
        <Stat label={t("economics.result")} value={money.zl(r.totals.result)} className={r.totals.result < 0 ? "text-danger" : "text-primary-ink"} />
        <Stat label={t("economics.resultPerHa")} value={money.perHa(r.totals.result, r.spreadAreaHa) ?? "—"} hint={r.spreadAreaHa ? fmt.ha(r.spreadAreaHa) : undefined} className={r.totals.result < 0 ? "text-danger" : "text-primary-ink"} />
      </div>
      <div>
        <Button size="sm" className={tapHeight} variant="ghost" onClick={() => setShowTotals(!showTotals)} aria-expanded={showTotals}>
          {showTotals ? t("economics.hideTotals") : t("economics.showTotals")}
        </Button>
        {showTotals && (
          <Card className="mt-2 max-w-xl p-4">
            <BreakdownTable b={r.totals} areaHa={r.spreadAreaHa || null} />
          </Card>
        )}
      </div>
      <Gaps report={r} crops={crops.data ?? []} />
      <Section
        title={by === "fields" ? t("economics.byFields") : t("economics.byCrops")}
        actions={
          <Segmented
            className={tapHeightOptions}
            label={t("economics.by")}
            value={by}
            onChange={onBy}
            options={[
              { value: "fields", label: t("economics.by.fields") },
              { value: "crops", label: t("economics.by.crops") },
            ]}
          />
        }
      >
        {rows.length === 0 ? (
          <EmptyState title={t("economics.emptyReport", { year: season })} text={t("economics.emptyReportText")} />
        ) : (
          <>
            <div aria-hidden className="mb-1.5 hidden grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_18px] gap-x-3 px-4 text-xs font-semibold text-muted md:grid">
              <span>{by === "fields" ? t("economics.field") : t("economics.crop")}</span>
              <span className="text-right">{t("economics.revenue")}</span>
              <span className="text-right">{t("economics.costs")}</span>
              <span className="text-right">{t("economics.result")}</span>
              <span className="text-right">{t("economics.resultPerHa")}</span>
            </div>
            <ul className="grid gap-2">
              {rows.map((row) => (
                <ReportRow key={row.key} row={row} report={r} previous={prevRows.find((p) => p.key === row.key)} costs={costs.data!} revenues={revenues.data!} crops={crops.data ?? []} by={by} />
              ))}
            </ul>
          </>
        )}
        {hasUnassigned && (
          <Card className="mt-3 p-4">
            <p className="mb-2 font-bold">{t("economics.unassigned")}</p>
            <p className="mb-3 text-sm text-muted">{t("economics.unassignedHint")}</p>
            <BreakdownTable b={u} areaHa={null} />
          </Card>
        )}
      </Section>
    </div>
  );
}

function Stat({ label, value, hint, className, warn }: { label: string; value: string; hint?: string; className?: string; warn?: boolean }) {
  return (
    <Card className="p-3.5">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className={cx("mt-0.5 text-lg font-extrabold tabular-nums lg:text-xl", className)}>{value}</p>
      {hint && <p className={cx("text-xs", warn ? "font-semibold text-warn" : "text-muted")}>{hint}</p>}
    </Card>
  );
}

/** Which amounts count (net or gross), with a prompt while the farm has not said. */
function BasisNote({ report }: { report: EconomicsReportDto }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className={cx("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border px-4 py-3 text-sm", report.basisChosen ? "border-line bg-surface-2" : "border-warn/40 bg-warn-soft")}>
        {report.basisChosen ? <Info size={18} aria-hidden className="shrink-0 text-muted" /> : <AlertTriangle size={18} aria-hidden className="shrink-0 text-warn" />}
        <p className="min-w-0 flex-1">
          <span className="font-semibold">{t(`economics.basis.${report.costBasis}`)}</span>
          {!report.basisChosen && <span className="block">{t("economics.basisNotChosen")}</span>}
        </p>
        <Button size="sm" className={tapHeight} onClick={() => setOpen(true)}>
          {report.basisChosen ? t("common.edit") : t("economics.basisChoose")}
        </Button>
      </div>
      {open && <BasisDialog current={report.basisChosen ? report.costBasis : null} onClose={() => setOpen(false)} />}
    </>
  );
}

function BasisDialog({ current, onClose }: { current: CostBasis | null; onClose: () => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const [busy, setBusy] = useState<CostBasis | null>(null);
  const choose = async (costBasis: CostBasis) => {
    setBusy(costBasis);
    const ok = await act(() => orgApi.put("/economics/settings", { costBasis }), t("common.saved"));
    setBusy(null);
    if (ok) onClose();
  };
  return (
    <Modal open onClose={onClose} title={t("economics.basisTitle")}>
      <p className="mb-3 text-sm text-muted">{t("economics.basisText")}</p>
      <div className="grid gap-2">
        {costBases.map((b) => (
          <button
            key={b}
            type="button"
            disabled={!!busy}
            onClick={() => choose(b)}
            className={cx("flex min-h-16 w-full flex-col items-start rounded-card border px-4 py-3 text-left hover:border-primary hover:bg-primary-soft", current === b ? "border-primary bg-primary-soft" : "border-line bg-surface")}
          >
            <span className="font-bold">{t(`economics.basisOption.${b}`)}</span>
            <span className="text-sm text-muted">{t(`economics.basisOption.${b}.hint`)}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

/** What the report cannot count yet, each with the way to fill it in. */
function Gaps({ report, crops }: { report: EconomicsReportDto; crops: CropDto[] }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const forms = useForms();
  if (!report.gaps.length) return null;
  const season = report.season;
  const quantity = (n: number, unit: string) => `${fmt.number(Math.round(n * 1000) / 1000)} ${unit}`;
  const item = (g: GapDto) => {
    switch (g.kind) {
      case "no_price":
        return {
          warn: true,
          text: t("economics.gap.noPrice", { product: g.productName, quantity: quantity(g.quantity, t(`unit.${g.unit}`)), n: g.lines }),
          action: (
            <Button size="sm" className={tapHeight} icon={<Plus size={16} aria-hidden />} onClick={() => forms.open({ kind: "purchase", productId: g.productId })}>
              {t("economics.addPurchase")}
            </Button>
          ),
        };
      case "no_crop": {
        const hasCrop = crops.some((c) => c.fieldId === g.fieldId);
        return {
          warn: true,
          text: t("economics.gap.noCrop", { field: fieldLabel(t, g.fieldName, g.fieldDeleted), n: g.treatments + g.yields + g.entries }),
          // A deleted field cannot be opened or given a crop.
          action: g.fieldDeleted ? null : hasCrop ? (
            <Link to={`/assets/${g.fieldId}`} className={buttonClass({ size: "sm", className: tapHeight })}>
              {t("economics.openField")}
            </Link>
          ) : (
            <Button size="sm" className={tapHeight} onClick={() => forms.open({ kind: "crop", preset: { fieldId: g.fieldId, season } })}>
              {t("crops.set")}
            </Button>
          ),
        };
      }
      case "no_area":
        return {
          warn: true,
          text: t("economics.gap.noArea", { field: fieldLabel(t, g.fieldName, g.fieldDeleted) }),
          action: g.fieldDeleted ? null : (
            <Link to={`/assets/${g.fieldId}`} className={buttonClass({ size: "sm", className: tapHeight })}>
              {t("economics.openField")}
            </Link>
          ),
        };
      case "unsold":
        return {
          warn: true,
          text: t("economics.gap.unsold", { crop: cropLabel(t, g.crop, g.cropName), quantity: quantity(g.quantity, t(`yieldUnit.${g.unit}`)) }),
          action: (
            <Button size="sm" className={tapHeight} icon={<Plus size={16} aria-hidden />} onClick={() => forms.open({ kind: "revenue", preset: { kind: "sale", season, crop: g.crop, cropName: g.cropName, output: g.output } })}>
              {t("economics.addSale")}
            </Button>
          ),
        };
      case "estimated":
        return {
          warn: false,
          text: t("economics.gap.estimated", { crop: cropLabel(t, g.crop, g.cropName), quantity: quantity(g.quantity, t(`yieldUnit.${g.unit}`)), value: money.zl(g.amount) }),
          action: (
            <Button size="sm" className={tapHeight} icon={<Plus size={16} aria-hidden />} onClick={() => forms.open({ kind: "revenue", preset: { kind: "sale", season, crop: g.crop, cropName: g.cropName, output: g.output } })}>
              {t("economics.addSale")}
            </Button>
          ),
        };
      case "sold_without_yield":
        return {
          warn: true,
          text: t("economics.gap.soldWithoutYield", { crop: cropLabel(t, g.crop, g.cropName), value: money.zl(g.amount) }),
          action: (
            <Link to={`/crops?season=${season}&view=yields`} className={buttonClass({ size: "sm", className: tapHeight })}>
              {t("economics.openYields")}
            </Link>
          ),
        };
      case "unspread":
        return { warn: true, text: t(g.crop ? "economics.gap.unspreadCrop" : "economics.gap.unspreadFarm", { value: money.zl(g.amount), crop: g.crop ? cropLabel(t, g.crop, g.cropName) : "" }), action: null };
    }
  };
  const items = report.gaps.map(item);
  const warnings = items.filter((i) => i.warn).length;
  return (
    <Section title={t("economics.gaps")} count={report.gaps.length}>
      {warnings > 0 && <p className="mb-2.5 text-sm text-muted">{t("economics.gapsHint")}</p>}
      <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
        {items.map((i, n) => (
          <li key={n} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
            {i.warn ? (
              <Badge tone="warn" icon={<AlertTriangle size={12} aria-hidden />}>
                {t("economics.missing")}
              </Badge>
            ) : (
              <Badge tone="info" icon={<Info size={12} aria-hidden />}>
                {t("economics.note")}
              </Badge>
            )}
            <p className="min-w-0 flex-1 basis-56 text-sm">{i.text}</p>
            {i.action}
          </li>
        ))}
      </ul>
    </Section>
  );
}
