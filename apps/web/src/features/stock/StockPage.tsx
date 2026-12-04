import { ArrowDown, ArrowUp, ArrowUpDown, Boxes, ChevronRight, Download } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { productKinds, stockWarnings, type ProductKind, type StockDto } from "@sierra/shared";
import { Button, Card, Chip, cx, EmptyState, PageHeader, PageLoader, Section, tapHeight } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { download, useMoney } from "../economics";
import { filterStock, quantityText, sortStock, stockCsv, type StockSortKey } from "./logic";
import { useStock } from "./queries";
import { StockBadges, StockNumber, StockWarnings } from "./StockParts";

const sortKeys: StockSortKey[] = ["name", "kind", "quantity", "planned", "afterPlanned", "value", "lastMovement"];

/** `/stock` (Magazyn): what the farm has of each product, what planned work needs, and what to fix. */
export function StockPage() {
  const t = useT();
  const { locale } = useLocale();
  const { can } = useOrg();
  const money = useMoney();
  const navigate = useNavigate();
  const stock = useStock();
  const [params, setParams] = useSearchParams();
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) if (v === null) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };
  const kind = (productKinds as readonly string[]).includes(params.get("kind") ?? "") ? (params.get("kind") as ProductKind) : "all";
  const attention = params.get("attention") === "1";
  const sort = (sortKeys as string[]).includes(params.get("sort") ?? "") ? (params.get("sort") as StockSortKey) : "name";
  const dir = params.get("dir") === "desc" ? "desc" : "asc";

  if (!stock.data) return <PageLoader />;
  const rows = stock.data;
  const header = (
    <PageHeader
      title={t("nav.stock")}
      subtitle={t("stock.subtitle")}
      actions={
        rows.length > 0 && (
          <Button icon={<Download size={18} aria-hidden />} onClick={() => download(`${t("stock.fileName")}.csv`, stockCsv(sortStock(rows, "name", "asc"), t, locale))}>
            {t("stock.export")}
          </Button>
        )
      }
    />
  );
  if (!rows.length)
    return (
      <>
        {header}
        <EmptyState icon={<Boxes size={22} aria-hidden />} title={t("stock.empty")} text={t("stock.emptyText")} action={<Button onClick={() => navigate("/products")}>{t("nav.products")}</Button>} />
      </>
    );

  // Most urgent first: a negative stock before a product that is merely low.
  const flagged = rows.filter((s) => s.warnings.length).sort((a, b) => stockWarnings.indexOf(a.warnings[0]!) - stockWarnings.indexOf(b.warnings[0]!));
  const onHand = rows.filter((s) => s.quantity > 0).length;
  const value = rows.some((s) => s.value) ? rows.reduce((sum, s) => sum + (s.value?.amount ?? 0), 0) : null;
  const basis = rows.find((s) => s.value)?.value?.basis ?? "gross";
  const shown = sortStock(filterStock(rows, kind, attention), sort, dir);
  const sortBy = (key: StockSortKey) => set({ sort: key, dir: key === sort && dir === "asc" ? "desc" : "asc" });

  return (
    <>
      {header}
      <div className="grid max-w-6xl grid-cols-1 gap-6">
        <div className={cx("grid gap-3", value !== null ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2")}>
          <Figure label={t("stock.productsOnHand")} value={String(onHand)} />
          <button type="button" onClick={() => set({ attention: attention ? null : "1" })} className="rounded-card text-left" aria-pressed={attention}>
            <Figure label={t("stock.attention")} value={String(flagged.length)} tone={flagged.length ? "warn" : "ok"} active={attention} />
          </button>
          {value !== null && <Figure label={t("stock.value")} value={money.zl(value)} hint={t(`stock.valueHint.${basis}`)} className="col-span-2 sm:col-span-1" />}
        </div>

        {flagged.length > 0 && (
          <Section title={t("stock.attention")} count={flagged.length}>
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2" aria-label={t("stock.attention")}>
              {flagged.map((s) => (
                <li key={s.productId}>
                  <Card className="p-3.5">
                    <div className="mb-2 flex items-baseline justify-between gap-3">
                      <Link to={`/products/${s.productId}`} className="min-w-0 break-words font-bold hover:underline">
                        {s.archived ? t("stock.archivedName", { name: s.name }) : s.name}
                      </Link>
                      <StockNumber stock={s} className="shrink-0 text-lg" />
                    </div>
                    <StockWarnings stock={s} />
                  </Card>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <div>
          <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-none" role="group" aria-label={t("stock.byKind")}>
            <Chip className={cx(tapHeight, "min-w-tap shrink-0 justify-center")} active={kind === "all"} onClick={() => set({ kind: null })}>
              {t("common.all")}
            </Chip>
            {productKinds.map((k) => (
              <Chip key={k} className={cx(tapHeight, "shrink-0")} active={kind === k} onClick={() => set({ kind: k })}>
                {t(`productKind.${k}`)}
              </Chip>
            ))}
            <Chip className={cx(tapHeight, "shrink-0")} active={attention} onClick={() => set({ attention: attention ? null : "1" })}>
              {t("stock.attentionOnly")}
            </Chip>
          </div>
          {!shown.length ? (
            <p className="text-sm text-muted">{attention ? t("stock.nothingNeedsAttention") : t("stock.nothingOfKind")}</p>
          ) : (
            <>
              <PhoneList rows={shown} />
              <DesktopTable rows={shown} sort={sort} dir={dir} onSort={sortBy} money={value !== null} />
            </>
          )}
          {!can("economics.manage") && <p className="mt-3 text-sm text-muted">{t("stock.employeeNote")}</p>}
        </div>
      </div>
    </>
  );
}

function Figure({ label, value, hint, tone, active, className }: { label: string; value: string; hint?: string; tone?: "warn" | "ok"; active?: boolean; className?: string }) {
  return (
    <Card className={cx("h-full p-3.5", active && "ring-2 ring-primary", className)}>
      <p className="text-xs font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className={cx("mt-0.5 text-2xl font-extrabold tabular-nums", tone === "warn" ? "text-warn" : tone === "ok" ? "text-primary-ink" : "text-fg")}>{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </Card>
  );
}

/** Phone: one card per product, the number big on the right, badges under the name. */
function PhoneList({ rows }: { rows: StockDto[] }) {
  const t = useT();
  const { locale } = useLocale();
  const money = useMoney();
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise lg:hidden" aria-label={t("nav.stock")}>
      {rows.map((s) => (
        <li key={s.productId}>
          <Link to={`/products/${s.productId}`} className="flex min-h-18 items-center gap-3 px-4 py-3 hover:bg-surface-2">
            <span className="min-w-0 flex-1">
              <span className="block break-words text-[0.9375rem] font-bold">{s.archived ? t("stock.archivedName", { name: s.name }) : s.name}</span>
              <span className="block text-sm text-muted">
                {[t(`productKind.${s.kind}`), s.planned ? `${t("stock.planned").toLowerCase()} ${quantityText(t, locale, s.planned, s.unit)}` : null].filter(Boolean).join(" · ")}
              </span>
              <StockBadges stock={s} className="mt-1.5" />
            </span>
            <span className="shrink-0 text-right">
              <StockNumber stock={s} className="block text-xl" />
              {s.value && s.value.amount > 0 && <span className="block text-xs text-muted tabular-nums">{money.zl(s.value.amount)}</span>}
            </span>
            <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Desktop: a table sorted by any column. */
function DesktopTable({ rows, sort, dir, onSort, money: withMoney }: { rows: StockDto[]; sort: StockSortKey; dir: "asc" | "desc"; onSort: (k: StockSortKey) => void; money: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const fmt = useFmt();
  const money = useMoney();
  const navigate = useNavigate();
  const q = (n: number, s: StockDto) => quantityText(t, locale, n, s.unit);
  const th = (key: StockSortKey, label: string, right = false): ReactNode => (
    <th scope="col" aria-sort={sort === key ? (dir === "asc" ? "ascending" : "descending") : "none"} className={cx("px-2 py-1.5 text-xs font-bold uppercase tracking-wide text-muted", right ? "text-right" : "text-left")}>
      <button type="button" onClick={() => onSort(key)} className={cx("inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-control px-1 uppercase tracking-wide hover:text-fg", right && "flex-row-reverse")} title={t("stock.sortBy", { col: label })}>
        {label}
        {sort === key ? dir === "asc" ? <ArrowUp size={13} aria-hidden /> : <ArrowDown size={13} aria-hidden /> : <ArrowUpDown size={13} className="opacity-40" aria-hidden />}
      </button>
    </th>
  );
  return (
    <div className="hidden overflow-x-auto rounded-card border border-line bg-surface shadow-raise lg:block">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            {th("name", t("stock.col.product"))}
            {th("kind", t("stock.col.kind"))}
            {th("quantity", t("stock.col.quantity"), true)}
            {th("planned", t("stock.col.planned"), true)}
            {th("afterPlanned", t("stock.col.afterPlanned"), true)}
            <th scope="col" className="whitespace-nowrap px-3 py-1.5 text-right text-xs font-bold uppercase tracking-wide text-muted">
              {t("stock.col.minimum")}
            </th>
            {withMoney && th("value", t("stock.col.value"), true)}
            {th("lastMovement", t("stock.col.lastMovement"), true)}
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.productId} onClick={() => navigate(`/products/${s.productId}`)} className="cursor-pointer border-b border-line last:border-b-0 hover:bg-surface-2">
              <th scope="row" className="px-3 py-2.5 text-left font-normal">
                <Link to={`/products/${s.productId}`} className="font-bold hover:underline" onClick={(e) => e.stopPropagation()}>
                  {s.archived ? t("stock.archivedName", { name: s.name }) : s.name}
                </Link>
                <StockBadges stock={s} className="mt-1" />
              </th>
              <td className="px-3 py-2.5 text-muted">{t(`productKind.${s.kind}`)}</td>
              <td className="px-3 py-2.5 text-right">
                <StockNumber stock={s} className="text-base" />
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">{s.planned ? q(s.planned, s) : "–"}</td>
              <td className={cx("px-3 py-2.5 text-right font-semibold tabular-nums", s.planned && s.afterPlanned < 0 && "text-danger")}>{s.planned ? q(s.afterPlanned, s) : "–"}</td>
              <td className="px-3 py-2.5 text-right tabular-nums text-muted">{s.minQuantity !== null ? q(s.minQuantity, s) : "–"}</td>
              {withMoney && (
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {s.value && s.quantity > 0 ? money.zl(s.value.amount) : "–"}
                  {!!s.value?.unpriced && <span className="block text-xs text-warn">{t("stock.unpriced", { q: q(s.value.unpriced, s) })}</span>}
                </td>
              )}
              <td className="px-3 py-2.5 text-right text-muted">{s.lastMovement ? fmt.day(s.lastMovement) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
