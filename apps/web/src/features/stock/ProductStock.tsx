import { ArrowRight, Boxes, CalendarClock, Pencil, Scale, ShoppingCart, Sprout } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router";
import type { StockDetailDto, StockMovementDto } from "@sierra/shared";
import { Button, Card, cx, Section, Spinner } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useMoney } from "../economics";
import { quantityText } from "./logic";
import { useStockDetail } from "./queries";
import { StockBadges, StockNumber, StockWarnings } from "./StockParts";

/** The stock section of a product's page: on hand, planned use, warnings with their fixes, value and history. */
export function ProductStock({ productId }: { productId: string }) {
  const t = useT();
  const { can } = useOrg();
  const forms = useForms();
  const detail = useStockDetail(productId);
  const s = detail.data;
  const manage = can("fieldwork.manage");
  return (
    <Section
      title={t("stock.section")}
      actions={
        <Link to="/stock" className="inline-flex min-h-9 items-center gap-1 rounded-control px-1 text-sm font-bold text-primary-ink hover:underline max-lg:min-h-tap">
          {t("stock.openList")}
          <ArrowRight size={15} aria-hidden />
        </Link>
      }
    >
      {!s ? (
        <Spinner className="mx-auto my-6 block" />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-muted">{t("stock.onHand")}</p>
                <StockNumber stock={s} className="block text-3xl" />
                <StockBadges stock={s} className="mt-1.5" />
              </div>
              {manage && (
                <div className="flex flex-wrap gap-2">
                  <Button icon={<Scale size={17} aria-hidden />} onClick={() => forms.open({ kind: "stockEntry", productId, entryKind: s.movements.length ? "count" : "opening" })}>
                    {s.movements.length ? t("stock.count") : t("stock.opening")}
                  </Button>
                  <Button variant="ghost" onClick={() => forms.open({ kind: "stockMinimum", productId })}>
                    {t("stock.setMinimum")}
                  </Button>
                </div>
              )}
            </div>
            <Figures stock={s} />
            <StockWarnings stock={s} onProductPage className="mt-3" />
          </Card>
          {s.plannedUses.length > 0 && <PlannedUses stock={s} />}
          {s.value && s.layers && s.layers.length > 0 && <ValueLayers stock={s} />}
          <History stock={s} />
        </div>
      )}
    </Section>
  );
}

function Figures({ stock: s }: { stock: StockDetailDto }) {
  const t = useT();
  const { locale } = useLocale();
  const money = useMoney();
  const q = (n: number) => quantityText(t, locale, n, s.unit);
  const facts: [string, ReactNode][] = [
    [t("stock.purchased"), q(s.purchased)],
    [t("stock.used"), q(s.used)],
    ...(s.corrected ? [[t("stock.corrected"), `${s.corrected > 0 ? "+" : ""}${q(s.corrected)}`] as [string, string]] : []),
    ...(s.planned ? [[t("stock.planned"), q(s.planned)] as [string, string], [t("stock.afterPlanned"), <span className={cx(s.afterPlanned < 0 && "text-danger")}>{q(s.afterPlanned)}</span>] as [string, ReactNode]] : []),
    [t("stock.minimum"), s.minQuantity !== null ? q(s.minQuantity) : <span className="font-normal text-muted">{t("stock.noMinimum")}</span>],
    ...(s.value ? [[t("stock.value"), <span>{money.zl(s.value.amount)}{s.value.unpriced > 0 && <span className="ml-1.5 font-normal text-warn">({t("stock.unpriced", { q: q(s.value.unpriced) })})</span>}</span>] as [string, ReactNode]] : []),
  ];
  return (
    <>
      <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)]">
        {facts.map(([k, v]) => (
          <Fragment key={k}>
            <dt className="text-muted">{k}</dt>
            <dd className="min-w-0 font-semibold tabular-nums">{v}</dd>
          </Fragment>
        ))}
      </dl>
      {s.value && <p className="mt-2 text-xs text-muted">{t(`stock.valueHint.${s.value.basis}`)}</p>}
    </>
  );
}

function PlannedUses({ stock: s }: { stock: StockDetailDto }) {
  const t = useT();
  const { locale } = useLocale();
  const fmt = useFmt();
  return (
    <div>
      <h3 className="mb-2 text-sm font-bold">{t("stock.plannedUses")}</h3>
      <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
        {s.plannedUses.map((p) => (
          <li key={p.treatmentId} className="flex min-h-12 items-center gap-3 px-3.5 py-2 text-sm">
            <CalendarClock size={17} className="shrink-0 text-info" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{t(`treatmentKind.${p.treatmentKind}`)}</span>
              <span className="text-muted"> · {p.fieldDeleted ? t("stock.deletedField", { name: p.fieldName }) : p.fieldName} · {fmt.day(p.date)}</span>
            </span>
            <span className="shrink-0 font-bold tabular-nums">−{quantityText(t, locale, p.quantity, s.unit)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ValueLayers({ stock: s }: { stock: StockDetailDto }) {
  const t = useT();
  const { locale } = useLocale();
  const fmt = useFmt();
  const money = useMoney();
  return (
    <details className="rounded-card border border-line bg-surface px-3.5 py-2">
      <summary className="flex min-h-10 cursor-pointer items-center text-sm font-bold max-lg:min-h-tap">{t("stock.layers")}</summary>
      <ul className="mb-1 grid gap-1 text-sm">
        {s.layers!.map((l) => (
          <li key={`${l.source}-${l.id}`} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0">
              <span className="font-semibold tabular-nums">{quantityText(t, locale, l.quantity, s.unit)}</span>
              <span className="text-muted">
                {" "}
                · {t(`stock.layer.${l.source}`, { date: fmt.day(l.date) })}
                {l.source !== "purchase" && ` · ${l.priceDate ? t("stock.layer.priceFrom", { date: fmt.day(l.priceDate) }) : t("stock.layer.noPrice")}`}
              </span>
            </span>
            <span className="shrink-0 tabular-nums">{l.amount === null ? "–" : money.zl(l.amount)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

const moveIcons: Record<StockMovementDto["kind"], ReactNode> = {
  purchase: <ShoppingCart size={17} className="shrink-0 text-primary-ink" aria-hidden />,
  use: <Sprout size={17} className="shrink-0 text-muted" aria-hidden />,
  opening: <Boxes size={17} className="shrink-0 text-info" aria-hidden />,
  count: <Scale size={17} className="shrink-0 text-info" aria-hidden />,
};

/** Newest first: every purchase, use and entry, with what it changed and the stock after it. Entries open for correcting. */
function History({ stock: s }: { stock: StockDetailDto }) {
  const t = useT();
  const { locale } = useLocale();
  const fmt = useFmt();
  const money = useMoney();
  const forms = useForms();
  const { can, member } = useOrg();
  const manage = can("fieldwork.manage");
  const q = (n: number, unit = s.unit) => quantityText(t, locale, n, unit);
  const title = (m: StockMovementDto) => {
    if (m.kind === "purchase") return [t("stock.move.purchase"), m.counterparty].filter(Boolean).join(": ");
    if (m.kind === "use") return `${t(`treatmentKind.${m.treatmentKind!}`)}: ${m.fieldDeleted ? t("stock.deletedField", { name: m.fieldName ?? "" }) : m.fieldName}`;
    return t(`stock.move.${m.kind}`);
  };
  const meta = (m: StockMovementDto) =>
    [
      fmt.day(m.date),
      m.kind === "purchase" && (m.unit !== s.unit ? q(m.quantity, m.unit) : null),
      m.kind === "purchase" && m.documentNo,
      m.kind === "purchase" && m.amount !== null && money.zl(m.amount),
      m.skipped && t("stock.move.skipped"),
      m.entry && t("stock.move.counted", { q: q(m.entry.quantity, m.entry.unit) }),
      m.entry?.note,
      m.entry?.createdBy && member(m.entry.createdBy)?.name,
    ]
      .filter(Boolean)
      .join(" · ");
  const rows = [...s.movements].reverse();
  return (
    <div>
      <h3 className="mb-2 text-sm font-bold">{t("stock.history")}</h3>
      {!rows.length ? (
        <p className="text-sm text-muted">{t("stock.historyEmpty")}</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface" aria-label={t("stock.history")}>
          {rows.map((m) => {
            const body = (
              <>
                {moveIcons[m.kind]}
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-semibold">{title(m)}</span>
                  <span className="block text-muted">{meta(m)}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={cx("block font-bold tabular-nums", m.skipped ? "text-muted line-through" : m.change < 0 ? "text-danger" : m.change > 0 ? "text-primary-ink" : "text-muted")}>
                    {m.change > 0 ? "+" : m.change < 0 ? "−" : "±"}
                    {q(Math.abs(m.change))}
                  </span>
                  <span className="block text-xs text-muted tabular-nums">{t("stock.move.balance", { q: q(m.balance) })}</span>
                </span>
              </>
            );
            return (
              <li key={`${m.kind}-${m.id}`}>
                {m.entry && manage ? (
                  <button type="button" onClick={() => forms.open({ kind: "stockEntry", productId: s.productId, entry: m.entry! })} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left text-sm hover:bg-surface-2">
                    {body}
                    <Pencil size={15} className="shrink-0 text-muted" aria-hidden />
                  </button>
                ) : (
                  <div className="flex min-h-14 items-center gap-3 px-3.5 py-2 text-sm">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
