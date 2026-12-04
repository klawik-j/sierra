import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { cx, IconButton } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { currentSeason } from "../fieldwork";
import { CropDot } from "./CropChip";
import type { CropArea } from "./grid";

/**
 * The seasons as a strip of buttons, the chosen one marked; arrows move the strip a season back or ahead. On a phone the
 * strip scrolls sideways.
 */
export function SeasonSwitcher({ seasons, value, onChange, onShift, className }: { seasons: readonly number[]; value: number; onChange: (season: number) => void; onShift?: (by: number) => void; className?: string }) {
  const t = useT();
  const now = currentSeason();
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = strip.current;
    const chosen = box?.querySelector<HTMLElement>("[aria-checked=true]");
    if (box && chosen) box.scrollLeft = chosen.offsetLeft - (box.clientWidth - chosen.offsetWidth) / 2;
  }, [value, seasons]);
  return (
    <div className={cx("flex min-w-0 items-center gap-1", className)}>
      {onShift && (
        <IconButton label={t("rotation.earlier")} onClick={() => onShift(-1)} className="shrink-0">
          <ChevronLeft size={18} aria-hidden />
        </IconButton>
      )}
      <div ref={strip} role="radiogroup" aria-label={t("rotation.season")} className="scrollbar-none relative flex min-w-0 gap-1 overflow-x-auto rounded-control bg-surface-3 p-1">
        {seasons.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={s === value}
            aria-label={String(s)}
            onClick={() => onChange(s)}
            className={cx(
              "flex min-h-9 shrink-0 flex-col items-center justify-center rounded-[0.5rem] px-3 text-sm font-bold leading-none tabular-nums transition-colors max-lg:min-h-tap",
              s === value ? "bg-surface text-fg shadow-raise" : "text-muted hover:text-fg",
            )}
          >
            {s}
            {s === now && <span className="mt-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-primary-ink">{t("rotation.now")}</span>}
          </button>
        ))}
      </div>
      {onShift && (
        <IconButton label={t("rotation.later")} onClick={() => onShift(1)} className="shrink-0">
          <ChevronRight size={18} aria-hidden />
        </IconButton>
      )}
    </div>
  );
}

/** Hectares per crop as one bar, each crop its colour. */
export function AreaBar({ areas, className }: { areas: readonly CropArea[]; className?: string }) {
  const fmt = useFmt();
  const total = areas.reduce((sum, a) => sum + a.areaHa, 0);
  if (!total) return <div className={cx("h-2.5 rounded-full bg-surface-3", className)} aria-hidden />;
  return (
    <div className={cx("flex h-2.5 overflow-hidden rounded-full bg-surface-3", className)} aria-hidden>
      {areas
        .filter((a) => a.areaHa > 0)
        .map((a) => (
          <span key={a.key} title={`${a.label} ${fmt.ha(a.areaHa)}`} style={{ width: `${(a.areaHa / total) * 100}%`, background: a.color }} className="h-full border-r border-surface last:border-r-0" />
        ))}
    </div>
  );
}

/** "● Pszenica ozima 42,10 ha · 3 pola", one per crop. */
export function AreaLegend({ areas, className }: { areas: readonly CropArea[]; className?: string }) {
  const t = useT();
  const fmt = useFmt();
  return (
    <ul className={cx("flex flex-wrap gap-x-4 gap-y-1.5 text-sm", className)}>
      {areas.map((a) => (
        <li key={a.key} className="flex items-center gap-1.5">
          <CropDot color={a.color} />
          <span className="font-semibold">{a.label}</span>
          <span className="tabular-nums text-muted">{a.areaHa > 0 ? fmt.ha(a.areaHa) : t("rotation.fieldCount", { n: a.fields })}</span>
        </li>
      ))}
    </ul>
  );
}
