import { Badge, Card, cx } from "../../core/ui";
import type { useFmt } from "../../core/format";

/** Signed hectares: "+0,12 ha", "−0,53 ha". */
export function signedHa(fmt: ReturnType<typeof useFmt>, n: number) {
  return n === 0 ? fmt.ha(0) : `${n > 0 ? "+" : "−"}${fmt.ha(Math.abs(n))}`;
}

export const pctText = (share: number, locale: string) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(share);

/** The parcel's designation as ARiMR prints it: a letter in a box. */
export function LpisLetter({ designation, className }: { designation: string; className?: string }) {
  return (
    <Badge tone="info" className={cx("min-w-9 justify-center px-2 text-sm font-extrabold", className)}>
      {designation}
    </Badge>
  );
}

/** Declared, Sierra's and the difference: a row each on a phone, three columns from a small tablet up. */
export function AreaFigures({ items, className }: { items: { title: string; value: string; note?: string; warn?: boolean }[]; className?: string }) {
  return (
    <Card className={cx("grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0", className)}>
      {items.map((f) => (
        <div key={f.title} className="flex min-w-0 items-baseline justify-between gap-3 px-4 py-2.5 sm:block sm:p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-muted sm:truncate">{f.title}</p>
          <p className="text-right sm:text-left">
            <span className={cx("block text-base font-extrabold tabular-nums tracking-tight sm:mt-0.5 sm:text-lg", f.warn && "text-warn")}>{f.value}</span>
            {f.note && <span className="block text-xs text-muted">{f.note}</span>}
          </p>
        </div>
      ))}
    </Card>
  );
}
