import { Check } from "lucide-react";
import type { ReactNode } from "react";
import type { CropDto } from "@sierra/shared";
import { cx } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { cropColor, cropName } from "../fieldwork";
import type { RotationRow } from "./grid";

/** "Pszenica ozima, poplon: Gorczyca" in a line, or "no crop". */
export function CropsLine({ crops, empty }: { crops: readonly CropDto[]; empty?: string }) {
  const t = useT();
  if (!crops.length) return <span className="text-muted">{empty ?? t("rotation.noCrop")}</span>;
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2">
      {crops.map((c) => (
        <span key={c.id} className="inline-flex items-center gap-1">
          <span className="size-2.5 shrink-0 rounded-full ring-1 ring-black/20" style={{ background: cropColor(c) }} aria-hidden />
          {c.role === "catch" ? `${t("rotation.catchShort")}: ${cropName(t, c)}` : cropName(t, c)}
        </span>
      ))}
    </span>
  );
}

/** Quick picks above the list: "Bez uprawy · 3", "Wszystkie · 8", "Po: Rzepak ozimy · 2". */
export function PickChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={cx("inline-flex min-h-tap items-center gap-2 rounded-full border px-3.5 text-sm font-bold transition-colors duration-150 lg:min-h-9", active ? "border-primary bg-primary-soft text-primary-ink" : "border-line bg-surface text-fg hover:bg-surface-2")}>
      {children}
    </button>
  );
}

/** Fields to tick, each with what it grows in two seasons (the one changed and the one before it). */
export function FieldChecklist({ rows, picked, onToggle, season, before, disabled }: { rows: readonly RotationRow[]; picked: readonly string[]; onToggle: (fieldId: string) => void; season: number; before: number; disabled?: (row: RotationRow) => boolean }) {
  const fmt = useFmt();
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line">
      {rows.map((r) => {
        const on = picked.includes(r.fieldId);
        const off = disabled?.(r) ?? false;
        return (
          <li key={r.fieldId}>
            <button type="button" role="checkbox" aria-checked={on} disabled={off} onClick={() => onToggle(r.fieldId)} className={cx("flex min-h-tap w-full items-center gap-3 px-3.5 py-2 text-left disabled:opacity-60", on ? "bg-primary-soft" : "enabled:hover:bg-surface-2")}>
              <span className={cx("flex size-6 shrink-0 items-center justify-center rounded-md border-2", on ? "border-primary bg-primary text-on-primary" : "border-line-strong")} aria-hidden>
                {on && <Check size={15} strokeWidth={3} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-2">
                  <span className="truncate font-bold">{r.name}</span>
                  {r.areaHa ? <span className="shrink-0 text-xs font-semibold text-muted">{fmt.ha(r.areaHa)}</span> : null}
                </span>
                <span className="grid gap-0.5 text-sm">
                  <span className="flex gap-1.5">
                    <span className="shrink-0 font-semibold tabular-nums text-muted">{before}:</span>
                    <CropsLine crops={r.cells.get(before) ?? []} />
                  </span>
                  <span className="flex gap-1.5">
                    <span className="shrink-0 font-semibold tabular-nums text-muted">{season}:</span>
                    <CropsLine crops={r.cells.get(season) ?? []} />
                  </span>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export const toggle = (list: readonly string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
