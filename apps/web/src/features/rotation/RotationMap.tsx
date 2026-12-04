import { Palette } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { Card, cx, Select } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useAssets } from "../assets";
import { LandMap, useFields, type MapShape } from "../fields";
import { cropColor, currentSeason, useCrops } from "../fieldwork";
import { CropsLine } from "./FieldChecklist";
import { buildRows, leadCrop, seasonAreas, seasonWindow, type RotationRow } from "./grid";
import { useColorMap, useRotationSeason } from "./season";
import { AreaBar, AreaLegend } from "./SeasonParts";

/** Field outlines filled with what each grows in `season` (its main crop, else its catch crop; grey without one). */
export function cropShapes(rows: readonly RotationRow[], boundaries: Map<string, MapShape["geometry"]>, season: number, selected?: string | null): MapShape[] {
  return rows.flatMap((r) => {
    const geometry = boundaries.get(r.fieldId);
    return geometry ? [{ id: r.fieldId, geometry, tone: "field" as const, label: r.name, color: cropColor(leadCrop(r, season)), selected: r.fieldId === selected }] : [];
  });
}

/** The rotation on the map: every field in its crop's colour for the chosen season, a legend with hectares, a tapped field's seasons. */
export function RotationMap({ rows, seasons, season }: { rows: readonly RotationRow[]; seasons: readonly number[]; season: number }) {
  const t = useT();
  const fmt = useFmt();
  const land = useFields();
  const [picked, setPicked] = useState<string | null>(null);
  const boundaries = useMemo(() => new Map((land.data ?? []).flatMap((l) => (l.boundary ? [[l.assetId, l.boundary] as const] : []))), [land.data]);
  const shapes = cropShapes(rows, boundaries, season, picked);
  const areas = seasonAreas(rows, season, t);
  const row = rows.find((r) => r.fieldId === picked);
  const missing = rows.length - shapes.length;
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <div className="relative">
        <LandMap shapes={shapes} fitKey={shapes.map((s) => s.id).join()} selectedId={picked} onShapeClick={setPicked} onPick={() => setPicked(null)} interaction="full" className="h-[calc(100dvh-22rem)] min-h-80 lg:h-[calc(100dvh-16rem)]" />
        {row && (
          <div className="absolute bottom-6 left-2 right-16 z-10 rounded-card border border-line bg-surface p-3 shadow-pop lg:bottom-2 lg:right-auto lg:w-96">
            <div className="flex items-baseline gap-2">
              <Link to={`/assets/${row.fieldId}`} className="min-w-0 flex-1 truncate font-bold hover:underline">
                {row.name}
              </Link>
              {row.areaHa ? <span className="shrink-0 text-sm text-muted">{fmt.ha(row.areaHa)}</span> : null}
            </div>
            <ul className="mt-1.5 grid gap-0.5 text-sm">
              {seasons.map((s) => (
                <li key={s} className={cx("flex gap-2", s === season && "font-bold")}>
                  <span className="w-10 shrink-0 tabular-nums text-muted">{s}</span>
                  <CropsLine crops={row.cells.get(s) ?? []} empty="—" />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <Card className="grid gap-3 p-4">
        <h2 className="font-bold">{t("rotation.legend", { year: season })}</h2>
        <AreaBar areas={areas} />
        <AreaLegend areas={areas} className="flex-col" />
        {missing > 0 && <p className="text-sm text-muted">{t("rotation.noOutline", { n: missing })}</p>}
      </Card>
    </div>
  );
}

/**
 * For the fields map: the switch that colours fields by crop and the season to colour by (shared with the rotation
 * grid), the colour of each field, and the legend.
 */
export function useCropColoring() {
  const t = useT();
  const { locale } = useLocale();
  const [on, setOn] = useColorMap();
  const [season, setSeason] = useRotationSeason();
  const assets = useAssets();
  const land = useFields();
  const crops = useCrops();
  const rows = useMemo(() => buildRows(assets.data ?? [], land.data ?? [], crops.data ?? [], locale), [assets.data, land.data, crops.data, locale]);
  const index = useMemo(() => new Map(rows.map((r) => [r.fieldId, r])), [rows]);
  const colorOf = useCallback(
    (fieldId: string) => {
      const row = index.get(fieldId);
      return on && row ? cropColor(leadCrop(row, season)) : undefined;
    },
    [index, on, season],
  );
  const control = (
    <div className="flex items-center gap-2">
      <Palette size={18} className="shrink-0 text-muted" aria-hidden />
      <Select value={on ? String(season) : ""} onChange={(e) => (e.target.value ? (setOn(true), setSeason(Number(e.target.value))) : setOn(false))} aria-label={t("rotation.colorBy")} className="w-auto min-w-44">
        <option value="">{t("rotation.colorOff")}</option>
        {[...new Set([...seasonWindow(currentSeason()), season])].sort((a, b) => b - a).map((s) => (
          <option key={s} value={s}>
            {t("rotation.colorSeason", { year: s })}
          </option>
        ))}
      </Select>
    </div>
  );
  const legend = on ? (
    <div className="grid gap-1.5 rounded-card border border-line bg-surface p-2.5">
      <AreaLegend areas={seasonAreas(rows, season, t)} className="gap-x-3 text-xs" />
      <Link to="/rotation" className="text-xs font-semibold text-primary-ink hover:underline">
        {t("rotation.openGrid")}
      </Link>
    </div>
  ) : null;
  return { on, season, colorOf, control, legend };
}
