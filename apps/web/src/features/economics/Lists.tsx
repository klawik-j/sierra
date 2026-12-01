import { ReceiptText } from "lucide-react";
import type { CostDto, CropDto, PurchaseDto, RevenueDto } from "@sierra/shared";
import { EmptyState, PageLoader, cx } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useCrops } from "../fieldwork";
import { cropLabel, targetLabel, useMoney } from "./labels";
import { useCosts, useEconomicsSettings, usePurchases, useRevenues } from "./queries";

const listClass = "divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise";

function Row({ onOpen, title, meta, amount, sub, danger }: { onOpen: () => void; title: string; meta: string; amount: string; sub?: string; danger?: boolean }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex min-h-16 w-full items-start gap-3 px-4 py-2.5 text-left hover:bg-surface-2">
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[0.9375rem] font-bold">{title}</span>
          <span className="block text-sm text-muted">{meta}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className={cx("block font-bold tabular-nums", danger ? "text-danger" : "text-primary-ink")}>{amount}</span>
          {sub && <span className="block text-xs text-muted">{sub}</span>}
        </span>
      </button>
    </li>
  );
}

/** Every purchase, newest first: the price list the treatment costs come from. */
export function PurchasesView() {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const forms = useForms();
  const purchases = usePurchases();
  const net = useEconomicsSettings().data?.costBasis === "net";
  if (!purchases.data) return <PageLoader />;
  if (!purchases.data.length) return <EmptyState icon={<ReceiptText size={22} aria-hidden />} title={t("economics.noPurchases")} text={t("economics.noPurchasesText")} />;
  return (
    <ul className={cx(listClass, "max-w-3xl")}>
      {purchases.data.map((p: PurchaseDto) => (
        <Row
          key={p.id}
          onOpen={() => forms.open({ kind: "purchase", purchase: p })}
          title={p.lines.map((l) => `${l.productName ?? l.description ?? "?"} ${fmt.number(l.quantity)} ${t(`unit.${l.unit}`)}`).join(", ")}
          meta={[fmt.day(p.date), p.counterparty, p.documentNo].filter(Boolean).join(" · ")}
          amount={money.zl(net ? p.netTotal : p.grossTotal)}
          sub={t(net ? "economics.net" : "economics.gross")}
          danger
        />
      ))}
    </ul>
  );
}

/** One season's costs (not products) or revenues. */
export function EntriesView({ kind, season }: { kind: "costs" | "revenues"; season: number }) {
  const t = useT();
  const costs = useCosts(season);
  const revenues = useRevenues(season);
  const crops = useCrops({ season });
  const list = kind === "costs" ? costs.data : revenues.data;
  if (!list || !crops.data) return <PageLoader />;
  if (!list.length) return <EmptyState icon={<ReceiptText size={22} aria-hidden />} title={t(kind === "costs" ? "economics.noCosts" : "economics.noRevenues", { year: season })} text={t(kind === "costs" ? "economics.noCostsText" : "economics.noRevenuesText")} />;
  return <ul className={cx(listClass, "max-w-3xl")}>{kind === "costs" ? (list as CostDto[]).map((c) => <CostRow key={c.id} cost={c} crops={crops.data!} />) : (list as RevenueDto[]).map((r) => <RevenueRow key={r.id} revenue={r} crops={crops.data!} />)}</ul>;
}

function CostRow({ cost, crops }: { cost: CostDto; crops: CropDto[] }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const forms = useForms();
  const net = useEconomicsSettings().data?.costBasis === "net";
  return (
    <Row
      onOpen={() => forms.open({ kind: "cost", cost })}
      title={cost.description ?? t(`costKey.${cost.category}`)}
      meta={[cost.description ? t(`costKey.${cost.category}`) : null, targetLabel(t, cost, crops), fmt.day(cost.date), cost.counterparty].filter(Boolean).join(" · ")}
      amount={money.zl(net ? cost.netAmount : cost.grossAmount)}
      danger
    />
  );
}

function RevenueRow({ revenue: r, crops }: { revenue: RevenueDto; crops: CropDto[] }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const forms = useForms();
  const net = useEconomicsSettings().data?.costBasis === "net";
  const amount = net ? r.netAmount : r.grossAmount;
  const what = r.crop && r.quantity !== null && r.unit ? `${cropLabel(t, r.crop, r.cropName)}${r.output && r.output !== "main" ? ` (${t(`yieldOutput.${r.output}`)})` : ""} ${fmt.number(r.quantity)} ${t(`yieldUnit.${r.unit}`)}` : null;
  return (
    <Row
      onOpen={() => forms.open({ kind: "revenue", revenue: r })}
      title={r.description ?? what ?? t(`revenueKind.${r.kind}`)}
      meta={[t(`revenueKind.${r.kind}`), r.description ? what : null, what ? null : targetLabel(t, r, crops), fmt.day(r.date), r.counterparty].filter(Boolean).join(" · ")}
      amount={money.zl(amount)}
      sub={r.quantity && r.unit ? t("economics.pricePerIs", { value: money.unitPrice(amount, r.quantity), unit: t(`yieldUnit.${r.unit}`) }) : undefined}
    />
  );
}
