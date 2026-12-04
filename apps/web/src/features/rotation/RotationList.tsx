import { AlertTriangle, Info, Plus } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { hintLevel, type RotationHint } from "@sierra/shared";
import { Card, cx } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { CropChipBody, cropTint, CropDot } from "./CropChip";
import { cropColor, cropName } from "../fieldwork";
import type { CropArea, RotationRow } from "./grid";
import type { GridActions } from "./RotationTable";

/**
 * The rotation on a phone: a card per field with its seasons as a strip that scrolls sideways, the chosen season in
 * view. A tap on a season opens it (an empty one goes straight to setting its crop).
 */
export function RotationList({ rows, groups, seasons, season, hints, actions }: { rows: readonly RotationRow[]; groups: { area: CropArea; rows: RotationRow[] }[] | null; seasons: readonly number[]; season: number; hints: Map<string, RotationHint[]>; actions: GridActions }) {
  const t = useT();
  const fmt = useFmt();
  const list = (items: readonly RotationRow[]) => (
    <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {items.map((r) => (
        <li key={r.fieldId}>
          <FieldStrip row={r} seasons={seasons} season={season} hints={hints} actions={actions} />
        </li>
      ))}
    </ul>
  );
  if (!groups) return list(rows);
  return (
    <div className="grid gap-5">
      {groups.map((g) => (
        <section key={g.area.key} aria-label={g.area.label}>
          <h3 className="mb-2 flex items-center gap-2 text-[0.9375rem] font-bold">
            <CropDot color={g.area.color} />
            {g.area.label}
            <span className="text-sm font-semibold text-muted">
              {g.area.areaHa > 0 && `${fmt.ha(g.area.areaHa)} · `}
              {t("rotation.fieldCount", { n: g.area.fields })}
            </span>
          </h3>
          {list(g.rows)}
        </section>
      ))}
    </div>
  );
}

function FieldStrip({ row, seasons, season, hints, actions }: { row: RotationRow; seasons: readonly number[]; season: number; hints: Map<string, RotationHint[]>; actions: GridActions }) {
  const t = useT();
  const fmt = useFmt();
  const strip = useRef<HTMLDivElement>(null);
  const chosen = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const box = strip.current;
    const cell = chosen.current;
    if (box && cell) box.scrollLeft = cell.offsetLeft - (box.clientWidth - cell.offsetWidth) / 2;
  }, [season, seasons]);

  return (
    <Card className="overflow-hidden p-0" aria-label={row.name} role="group">
      <div className="flex items-baseline gap-2 px-3.5 pb-1.5 pt-3">
        <span className="min-w-0 flex-1 truncate text-base font-bold">{row.name}</span>
        <span className="shrink-0 text-sm text-muted">{row.areaHa ? fmt.ha(row.areaHa) : t("rotation.noArea")}</span>
      </div>
      <div ref={strip} className="scrollbar-none flex snap-x gap-1.5 overflow-x-auto px-3.5 pb-3">
        {seasons.map((s) => {
          const crops = row.cells.get(s) ?? [];
          const own = hints.get(`${row.fieldId}:${s}`) ?? [];
          const warn = own.some((h) => hintLevel(h) === "warn");
          const open = () => (!crops.length && actions.addCrop ? actions.addCrop(row, s) : actions.openCell(row, s));
          const lead = crops[0];
          const label = [t("fieldwork.season", { year: s }), crops.map((c) => cropName(t, c)).join(", ") || t("rotation.noCrop"), own.length ? t("rotation.hintCount", { n: own.length }) : ""].filter(Boolean).join(" · ");
          return (
            <button
              key={s}
              ref={s === season ? chosen : undefined}
              type="button"
              onClick={open}
              disabled={!crops.length && !actions.addCrop}
              aria-label={label}
              style={lead ? cropTint(cropColor(lead), 22) : undefined}
              className={cx(
                "flex min-h-[4.75rem] w-[7.75rem] shrink-0 snap-center flex-col items-start gap-1 rounded-control border p-2 text-left text-[0.8125rem] leading-tight",
                !lead && "border-dashed border-line bg-surface-2 text-muted",
                s === season && "outline-2 outline-offset-1 outline-primary",
              )}
            >
              <span className="flex w-full items-center gap-1 text-xs font-bold tabular-nums text-muted">
                {s}
                {own.length > 0 && (warn ? <AlertTriangle size={14} className="ml-auto text-warn" aria-hidden /> : <Info size={14} className="ml-auto text-info" aria-hidden />)}
              </span>
              {crops.length ? (
                crops.map((c) => (
                  <span key={c.id} className="flex w-full min-w-0 items-start gap-1.5 text-fg [&>span:first-child]:mt-[3px]">
                    <CropChipBody crop={c} compact />
                  </span>
                ))
              ) : (
                <span className="flex items-center gap-1">
                  {actions.addCrop && <Plus size={14} aria-hidden />}
                  {actions.addCrop ? t("rotation.setCrop") : "—"}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </Card>
  );
}
