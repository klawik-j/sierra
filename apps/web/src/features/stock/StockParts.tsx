import { Ban, CircleAlert, CircleCheck, Hourglass, PackageX, Plus, ReceiptText, Scale, TrendingDown } from "lucide-react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import type { StockDto, StockWarning } from "@sierra/shared";
import { Badge, Button, cx, tapHeight } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { quantityText, stateLabel, stockState, toneOf, warningFixes, warningText, type StockFix, type StockState } from "./logic";
import { useStock } from "./queries";

const icons: Record<StockState, ReactNode> = {
  negative: <CircleAlert size={12} aria-hidden />,
  expired: <Ban size={12} aria-hidden />,
  shortage: <TrendingDown size={12} aria-hidden />,
  low: <TrendingDown size={12} aria-hidden />,
  use_up: <Hourglass size={12} aria-hidden />,
  unconverted: <Scale size={12} aria-hidden />,
  empty: <PackageX size={12} aria-hidden />,
  ok: <CircleCheck size={12} aria-hidden />,
};

/** A badge of a state or warning: "Stan ujemny" red, "Niski stan" amber, "Brak" grey. */
export function StateBadge({ stock, state }: { stock: StockDto; state: StockState }) {
  const t = useT();
  const fmt = useFmt();
  return (
    <Badge tone={toneOf(state)} icon={icons[state]}>
      {stateLabel(t, stock, state, fmt.day)}
    </Badge>
  );
}

/** Every warning of a product as badges, or its plain state when nothing is wrong. */
export function StockBadges({ stock, className }: { stock: StockDto; className?: string }) {
  const states: StockState[] = stock.warnings.length ? stock.warnings : [stockState(stock)];
  return (
    <span className={cx("flex flex-wrap gap-1.5", className)}>
      {states.map((s) => (
        <StateBadge key={s} stock={stock} state={s} />
      ))}
    </span>
  );
}

/** The big number: what is on hand, red when negative, muted when nothing is left. */
export function StockNumber({ stock, className }: { stock: StockDto; className?: string }) {
  const t = useT();
  const { locale } = useLocale();
  return (
    <span className={cx("whitespace-nowrap font-extrabold tabular-nums", stock.quantity < 0 ? "text-danger" : stock.quantity === 0 ? "text-muted" : "text-fg", className)}>{quantityText(t, locale, stock.quantity, stock.unit)}</span>
  );
}

/** Runs a one-tap fix: opens the purchase or stock form for the product, or the page where it is fixed. */
export function useStockFix() {
  const forms = useForms();
  const navigate = useNavigate();
  return (fix: StockFix, productId: string) => {
    if (fix === "purchase") forms.open({ kind: "purchase", productId });
    else if (fix === "count" || fix === "opening") forms.open({ kind: "stockEntry", productId, entryKind: fix });
    else if (fix === "product") navigate(`/products/${productId}`);
    else navigate("/economics?view=purchases");
  };
}

const fixIcons: Record<StockFix, ReactNode> = {
  purchase: <Plus size={16} strokeWidth={2.5} aria-hidden />,
  opening: <Scale size={16} aria-hidden />,
  count: <Scale size={16} aria-hidden />,
  product: undefined,
  purchases: <ReceiptText size={16} aria-hidden />,
};

/** A product's warnings, each with what it means and the buttons that fix it. */
export function StockWarnings({ stock, onProductPage = false, className }: { stock: StockDto; onProductPage?: boolean; className?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const fmt = useFmt();
  const { can } = useOrg();
  const fix = useStockFix();
  if (!stock.warnings.length) return null;
  const allowed = { purchases: can("economics.manage"), stock: can("fieldwork.manage") };
  return (
    <ul className={cx("grid gap-2", className)}>
      {stock.warnings.map((w: StockWarning) => {
        const fixes = warningFixes(w, allowed, onProductPage);
        const tone = toneOf(w);
        return (
          <li key={w} className={cx("rounded-control border-l-4 px-3 py-2", tone === "danger" ? "border-danger bg-danger-soft" : tone === "warn" ? "border-warn bg-warn-soft" : "border-info bg-info-soft")}>
            <p className={cx("text-sm font-semibold", tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn" : "text-info")}>{warningText(t, locale, stock, w, fmt.day)}</p>
            {fixes.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {fixes.map((f, i) => (
                  <Button key={f} size="sm" variant={i === 0 ? "primary" : "secondary"} className={tapHeight} icon={fixIcons[f]} onClick={() => fix(f, stock.productId)}>
                    {t(`stock.fix.${f}`)}
                  </Button>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** "w magazynie: 120 l" for the treatment form's product picker and lines; red when nothing is left or it is negative. */
export function StockHint({ productId, className }: { productId: string; className?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const stock = useStock().data?.find((s) => s.productId === productId);
  if (!stock || (stock.quantity === 0 && !stock.lastMovement)) return null;
  const tone = stock.quantity <= 0 || stock.warnings.includes("expired") ? "text-danger" : stock.warnings.includes("low") || stock.warnings.includes("shortage") ? "text-warn" : "text-muted";
  return <span className={cx("text-xs font-semibold tabular-nums", tone, className)}>{t("stock.inStock", { q: quantityText(t, locale, stock.quantity, stock.unit) })}</span>;
}
