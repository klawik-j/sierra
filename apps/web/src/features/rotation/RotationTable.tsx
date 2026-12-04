import { AlertTriangle, Info, Plus } from "lucide-react";
import { Fragment } from "react";
import { hintLevel, type CropDto, type RotationHint } from "@sierra/shared";
import { cx } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { cropName, currentSeason } from "../fieldwork";
import { CropChip, CropDot } from "./CropChip";
import { seasonAreas, type CropArea, type RotationRow } from "./grid";
import { AreaBar } from "./SeasonParts";

export interface GridActions {
  /** Managers: a crop to edit, or a field and season to add one to. */
  editCrop?: (crop: CropDto) => void;
  addCrop?: (row: RotationRow, season: number) => void;
  /** The cell in detail: its crops, its hints and why. */
  openCell: (row: RotationRow, season: number) => void;
  fill?: (season: number) => void;
}

/** A warning or info mark for a cell's hints; opens the cell. */
export function HintMark({ hints, onClick, label }: { hints: readonly RotationHint[]; onClick: () => void; label: string }) {
  if (!hints.length) return null;
  const warn = hints.some((h) => hintLevel(h) === "warn");
  const Icon = warn ? AlertTriangle : Info;
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={cx("inline-flex size-8 shrink-0 items-center justify-center rounded-full", warn ? "bg-warn-soft text-warn" : "bg-info-soft text-info")}>
      <Icon size={16} aria-hidden />
    </button>
  );
}

/**
 * The rotation as a table for wide screens: a row per field, a column per season. The field column and the season
 * header stay in view while the table scrolls; the chosen season is tinted; each season's header carries a bar of its
 * hectares per crop.
 */
export function RotationTable({ rows, groups, seasons, season, onSeason, hints, actions }: { rows: readonly RotationRow[]; groups: { area: CropArea; rows: RotationRow[] }[] | null; seasons: readonly number[]; season: number; onSeason: (s: number) => void; hints: Map<string, RotationHint[]>; actions: GridActions }) {
  const t = useT();
  const fmt = useFmt();
  const now = currentSeason();
  const head = "sticky top-0 z-10 border-b border-line bg-surface px-2.5 py-2 text-left align-bottom";
  const rowOf = (r: RotationRow) => (
    <tr key={r.fieldId} className="group">
      <th scope="row" className="sticky left-0 z-[5] border-b border-r border-line bg-surface px-3 py-2 text-left align-top font-normal group-hover:bg-surface-2">
        <span className="block max-w-52 truncate font-bold">{r.name}</span>
        <span className="block text-xs text-muted">{r.areaHa ? fmt.ha(r.areaHa) : t("rotation.noArea")}</span>
      </th>
      {seasons.map((s) => {
        const crops = r.cells.get(s) ?? [];
        const own = hints.get(`${r.fieldId}:${s}`) ?? [];
        return (
          <td key={s} className={cx("min-w-36 border-b border-line px-2 py-1.5 align-top", s === season && "bg-primary-soft/40")}>
            <div className="flex min-h-9 flex-wrap items-center gap-1">
              {crops.map((c) => (
                <CropChip key={c.id} crop={c} onClick={actions.editCrop ? () => actions.editCrop!(c) : undefined} label={actions.editCrop ? t("rotation.editCrop", { crop: cropName(t, c), field: r.name, year: s }) : undefined} />
              ))}
              {actions.addCrop &&
                (crops.length ? (
                  <button type="button" onClick={() => actions.addCrop!(r, s)} aria-label={t("rotation.addCropTo", { field: r.name, year: s })} className="inline-flex size-8 items-center justify-center rounded-full text-muted opacity-0 hover:bg-surface-3 hover:text-fg focus-visible:opacity-100 group-hover:opacity-100">
                    <Plus size={16} aria-hidden />
                  </button>
                ) : (
                  <button type="button" onClick={() => actions.addCrop!(r, s)} aria-label={t("rotation.addCropTo", { field: r.name, year: s })} className="flex min-h-9 flex-1 items-center gap-1.5 rounded-control border border-dashed border-line px-2.5 text-sm text-muted hover:border-primary hover:text-primary-ink">
                    <Plus size={15} aria-hidden />
                    {t("rotation.setCrop")}
                  </button>
                ))}
              <HintMark hints={own} onClick={() => actions.openCell(r, s)} label={t("rotation.hintsOf", { field: r.name, year: s, n: own.length })} />
            </div>
          </td>
        );
      })}
    </tr>
  );

  return (
    <div className="max-h-[calc(100dvh-14rem)] min-h-64 overflow-auto rounded-card border border-line bg-surface shadow-raise">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th scope="col" className={cx(head, "left-0 z-20 border-r")}>
              {t("rotation.field")}
            </th>
            {seasons.map((s) => (
              <th key={s} scope="col" className={cx(head, s === season && "bg-primary-soft")}>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => onSeason(s)} aria-pressed={s === season} className="-mx-1 rounded-control px-1 py-0.5 text-left font-bold hover:bg-surface-3">
                    {t("fieldwork.season", { year: s })}
                    {s === now && <span className="ml-1.5 text-[0.6875rem] font-semibold uppercase text-primary-ink">{t("rotation.now")}</span>}
                  </button>
                  {actions.fill && (
                    <button type="button" onClick={() => actions.fill!(s)} className="ml-auto rounded-control px-1.5 py-0.5 text-xs font-semibold text-primary-ink hover:bg-surface-3">
                      {t("rotation.fillShort")}
                    </button>
                  )}
                </div>
                <AreaBar areas={seasonAreas(rows, s, t)} className="mt-1.5" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups
            ? groups.map((g) => (
                <Fragment key={g.area.key}>
                  <tr>
                    <th scope="rowgroup" colSpan={seasons.length + 1} className="sticky left-0 border-b border-line bg-surface-2 px-3 py-1.5 text-left">
                      <span className="inline-flex items-center gap-2 font-bold">
                        <CropDot color={g.area.color} />
                        {g.area.label}
                        <span className="font-semibold text-muted">
                          {g.area.areaHa > 0 && `${fmt.ha(g.area.areaHa)} · `}
                          {t("rotation.fieldCount", { n: g.area.fields })}
                        </span>
                      </span>
                    </th>
                  </tr>
                  {g.rows.map(rowOf)}
                </Fragment>
              ))
            : rows.map(rowOf)}
        </tbody>
      </table>
    </div>
  );
}
