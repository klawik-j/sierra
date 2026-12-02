import { AlertTriangle, ChevronDown, Info } from "lucide-react";
import { useState, type ReactNode } from "react";
import { reportCostKeys, type BreakdownDto, type CostDto, type CropDto, type EconomicsReportDto, type ReportRowDto, type RevenueDto, type TreatmentCostDto } from "@sierra/shared";
import { Badge, Card, cx } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { treatmentIcons } from "../fieldwork";
import { cropLabel, fieldLabel, targetLabel, useMoney } from "./labels";

/** A row's name: the field, the crop, or "no crop". */
export function rowName(t: ReturnType<typeof useT>, row: ReportRowDto) {
  if (row.fieldId) return fieldLabel(t, row.fieldName ?? "—", row.fieldDeleted);
  if (row.crop) return cropLabel(t, row.crop, row.cropName);
  return t("economics.noCropRow");
}

const tone = (n: number) => (n > 0 ? "text-primary-ink" : n < 0 ? "text-danger" : "text-muted");

/** One field or crop: result and result per hectare; opens to every figure and where it came from. */
export function ReportRow({ row, report, previous, costs, revenues, crops, by }: { row: ReportRowDto; report: EconomicsReportDto; previous?: ReportRowDto; costs: CostDto[]; revenues: RevenueDto[]; crops: CropDto[]; by: "fields" | "crops" }) {
  const t = useT();
  const money = useMoney();
  const fmt = useFmt();
  const [open, setOpen] = useState(false);
  const b = row.breakdown;
  const perHa = money.perHa(b.result, row.areaHa);
  const prevPerHa = previous ? money.perHa(previous.breakdown.result, previous.areaHa) : null;
  const costsTotal = b.directTotal + b.overheadTotal;
  return (
    <li>
      <Card className="overflow-hidden">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-surface-2 md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto] md:items-center">
          <span className="min-w-0">
            <span className="block truncate text-[0.9375rem] font-bold">{rowName(t, row)}</span>
            <span className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
              {row.areaHa ? fmt.ha(row.areaHa) : t("economics.noArea")}
              {b.unpriced > 0 && (
                <Badge tone="warn" icon={<AlertTriangle size={12} aria-hidden />}>
                  {t("economics.badge.unpriced")}
                </Badge>
              )}
              {b.estimate !== 0 && <Badge tone="info">{t("economics.badge.estimate")}</Badge>}
              {row.noYield && <Badge tone="muted">{t("economics.badge.noYield")}</Badge>}
            </span>
          </span>
          <span className="text-right md:hidden">
            <span className={cx("block text-base font-extrabold tabular-nums", tone(b.result))}>{money.zl(b.result)}</span>
            {perHa && <span className="block text-sm tabular-nums text-muted">{t("economics.perHaValue", { value: perHa })}</span>}
          </span>
          <span className="col-span-2 text-sm text-muted md:hidden">
            {t("economics.revenue")} {money.zl(b.revenue)} · {t("economics.costs")} {money.zl(costsTotal)}
            {prevPerHa && ` · ${t("economics.prevSeason", { year: report.season - 1, value: prevPerHa })}`}
          </span>
          <Num label={t("economics.revenue")} value={money.zl(b.revenue)} />
          <Num label={t("economics.costs")} value={money.zl(costsTotal)} />
          <Num label={t("economics.result")} value={money.zl(b.result)} className={cx("font-extrabold", tone(b.result))} />
          <Num label={t("economics.resultPerHa")} value={perHa ?? "—"} hint={prevPerHa ? t("economics.prevSeasonShort", { year: report.season - 1, value: prevPerHa }) : undefined} className={tone(b.result)} />
          <ChevronDown size={18} aria-hidden className={cx("hidden text-muted transition-transform md:block", open && "rotate-180")} />
        </button>
        {open && <RowDetail row={row} report={report} costs={costs} revenues={revenues} crops={crops} by={by} />}
      </Card>
    </li>
  );
}

function Num({ label, value, hint, className }: { label: string; value: string; hint?: string; className?: string }) {
  return (
    <span className="hidden text-right md:block">
      <span className="sr-only">{label}: </span>
      <span className={cx("block font-semibold tabular-nums", className)}>{value}</span>
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </span>
  );
}

/** The figures of a row, line by line, in zł and zł/ha. */
export function BreakdownTable({ b, areaHa }: { b: BreakdownDto; areaHa: number | null }) {
  const t = useT();
  const money = useMoney();
  const line = (label: ReactNode, value: number, strong = false, key?: string) => (
    <tr key={key} className={cx(strong && "border-t border-line font-bold")}>
      <th scope="row" className={cx("py-1 pr-2 text-left", strong ? "font-bold" : "font-normal")}>
        {label}
      </th>
      <td className={cx("py-1 text-right tabular-nums", strong && tone(value))}>{money.zl(value)}</td>
      <td className="py-1 pl-3 text-right tabular-nums text-muted">{money.perHa(value, areaHa) ?? "—"}</td>
    </tr>
  );
  const nonZero = (rec: Partial<Record<string, number>>) => reportCostKeys.filter((k) => rec[k]);
  // Costs are shown as negative amounts; a zero stays a plain zero.
  const neg = (n: number) => (n === 0 ? 0 : -n);
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-xs text-muted">
          <th scope="col" className="pb-1 text-left font-semibold">
            <span className="sr-only">{t("economics.item")}</span>
          </th>
          <th scope="col" className="pb-1 text-right font-semibold">
            {t("economics.amountCol")}
          </th>
          <th scope="col" className="pb-1 pl-3 text-right font-semibold">
            {t("economics.perHa")}
          </th>
        </tr>
      </thead>
      <tbody>
        {b.sales !== 0 && line(t("economics.line.sales"), b.sales)}
        {b.valuation !== 0 && line(t("economics.line.valuation"), b.valuation)}
        {b.estimate !== 0 && line(t("economics.line.estimate"), b.estimate)}
        {b.subsidies !== 0 && line(t("economics.line.subsidies"), b.subsidies)}
        {b.otherRevenue !== 0 && line(t("economics.line.otherRevenue"), b.otherRevenue)}
        {line(t("economics.line.revenue"), b.revenue, true)}
        {nonZero(b.direct).map((k) => line(t(`costKey.${k}`), neg(b.direct[k]!), false, `d-${k}`))}
        {line(t("economics.line.direct"), neg(b.directTotal), true)}
        {line(t("economics.line.margin"), b.margin, true)}
        {nonZero(b.overhead).map((k) => line(t(`costKey.${k}`), neg(b.overhead[k]!), false, `o-${k}`))}
        {b.overheadTotal !== 0 && line(t("economics.line.overhead"), neg(b.overheadTotal), true)}
        {line(t("economics.line.result"), b.result, true)}
      </tbody>
    </table>
  );
}

function RowDetail({ row, report, costs, revenues, crops, by }: { row: ReportRowDto; report: EconomicsReportDto; costs: CostDto[]; revenues: RevenueDto[]; crops: CropDto[]; by: "fields" | "crops" }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const forms = useForms();
  // Work without products (tillage, harvest) costs nothing here; its contract or fuel costs are entered as costs.
  const treatments = report.treatments.filter((x) => x.lines.length > 0 && row.treatmentIds.includes(x.treatmentId));
  return (
    <div className="grid gap-5 border-t border-line px-4 py-4 lg:grid-cols-2">
      {row.fieldDeleted && (
        <p className="flex items-start gap-2 rounded-card bg-surface-2 px-3 py-2 text-sm text-muted lg:col-span-2">
          <Info size={16} aria-hidden className="mt-0.5 shrink-0" />
          {t("economics.deletedFieldNote")}
        </p>
      )}
      <div>
        <BreakdownTable b={row.breakdown} areaHa={row.areaHa} />
        {row.breakdown.overheadTotal !== 0 && <p className="mt-2 text-xs text-muted">{t("economics.overheadHint", { ha: fmt.ha(report.spreadAreaHa) })}</p>}
      </div>
      <div className="grid content-start gap-4">
        {row.harvest.length > 0 && (
          <DetailList title={t("economics.harvest")}>
            {row.harvest.map((h) => {
              const pool = report.pools.find((p) => p.key === h.pool)!;
              const unit = t(`yieldUnit.${pool.unit}`);
              return (
                <li key={h.pool} className="py-1.5 text-sm">
                  <span className="font-semibold">
                    {cropLabel(t, pool.crop, pool.cropName)}
                    {pool.output !== "main" && ` · ${t(`yieldOutput.${pool.output}`)}`}: {fmt.number(Math.round(h.quantity * 1000) / 1000)} {unit}
                  </span>
                  <span className="block text-muted">
                    {pool.price !== null ? t("economics.poolPrice", { value: money.unitPrice(pool.price, 1), unit }) : t("economics.poolNoPrice")}
                    {h.estimate !== 0 && ` · ${t("economics.estimateOf", { value: money.zl(h.estimate) })}`}
                  </span>
                </li>
              );
            })}
          </DetailList>
        )}
        {treatments.length > 0 && (
          <DetailList title={t("economics.treatments")}>
            {treatments.map((x) => (
              <TreatmentCostItem key={x.treatmentId} cost={x} field={by === "crops" ? fieldLabel(t, x.fieldName, !!report.fields.find((f) => f.fieldId === x.fieldId)?.fieldDeleted) : undefined} />
            ))}
          </DetailList>
        )}
        {row.items.length > 0 && (
          <DetailList title={t("economics.entries")}>
            {row.items.map((item) => {
              const entry = item.ref === "cost" ? costs.find((c) => c.id === item.id) : revenues.find((r) => r.id === item.id);
              if (!entry) return null;
              const name = entry.description ?? ("category" in entry ? t(`costKey.${entry.category}`) : t(`revenueKind.${entry.kind}`));
              return (
                <li key={`${item.ref}:${item.id}`}>
                  <button type="button" onClick={() => forms.open(item.ref === "cost" ? { kind: "cost", cost: entry as CostDto } : { kind: "revenue", revenue: entry as RevenueDto })} className="flex min-h-11 w-full items-center gap-2 py-1 text-left text-sm hover:underline">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{name}</span>
                      <span className="block text-muted">{item.spread ? t("economics.shareOf", { total: money.zl(report.costBasis === "net" ? entry.netAmount : entry.grossAmount), target: targetLabel(t, entry, crops) }) : targetLabel(t, entry, crops)}</span>
                    </span>
                    <span className={cx("shrink-0 font-semibold tabular-nums", item.ref === "cost" ? "text-danger" : "text-primary-ink")}>{money.zl(item.ref === "cost" && item.amount ? -item.amount : item.amount)}</span>
                  </button>
                </li>
              );
            })}
          </DetailList>
        )}
      </div>
    </div>
  );
}

function DetailList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">{title}</h3>
      <ul className="divide-y divide-line">{children}</ul>
    </section>
  );
}

/** A treatment's cost: each product's quantity, its price and the purchase the price came from; a missing price says so. */
export function TreatmentCostItem({ cost, field }: { cost: TreatmentCostDto; field?: string }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const forms = useForms();
  const Icon = treatmentIcons[cost.kind];
  return (
    <li className="py-2 text-sm">
      <div className="flex items-start gap-2">
        <Icon size={16} aria-hidden className="mt-0.5 shrink-0 text-muted" />
        <span className="min-w-0 flex-1 font-semibold">
          {t(`treatmentKind.${cost.kind}`)} · {fmt.day(cost.date)}
          {field && <span className="font-normal text-muted"> · {field}</span>}
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block font-semibold">{money.zl(cost.total)}</span>
          <span className="block text-xs text-muted">{t("economics.perHaValue", { value: money.perHa(cost.total, cost.areaHa) ?? "—" })}</span>
        </span>
      </div>
      <ul className="mt-1 grid gap-1 pl-6">
        {cost.lines.map((l, i) => (
          <li key={i} className="text-muted">
            <span className="text-fg">{l.productName}</span> {fmt.number(l.quantity)} {t(`unit.${l.unit}`)}
            {l.cost !== null && l.price ? (
              <>
                {" "}
                = <span className="font-semibold text-fg">{money.zl(l.cost)}</span>
                <span className="block text-xs">
                  {t("economics.priceFrom", { amount: money.zl(l.price.amount), quantity: `${fmt.number(l.price.quantity)} ${t(`unit.${l.price.unit}`)}`, date: fmt.day(l.price.date) })}
                  {l.price.counterparty && ` · ${l.price.counterparty}`}
                  {l.price.later && (
                    <Badge tone="info" className="ml-1.5" icon={<Info size={11} aria-hidden />}>
                      {t("economics.laterPurchase")}
                    </Badge>
                  )}
                </span>
              </>
            ) : (
              <button type="button" onClick={() => forms.open({ kind: "purchase", productId: l.productId })} className="ml-1 inline-flex min-h-9 items-center max-lg:-my-1 max-lg:min-h-tap">
                <Badge tone="warn" icon={<AlertTriangle size={11} aria-hidden />}>
                  {t("economics.noPriceAdd")}
                </Badge>
              </button>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}
