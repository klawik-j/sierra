import { CloudSun, X } from "lucide-react";
import { useMemo } from "react";
import { SATELLITE_FEW_PIXELS, SATELLITE_MIN_PIXELS, SATELLITE_MOSTLY_CLEAR, satelliteIndices, satelliteWindow, type SatelliteIndex } from "@sierra/shared";
import { ApiError } from "../../core/api";
import { useFmt, todayStr } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { Button, Card, Chip, IconButton, Segmented, Select, Skeleton, Spinner, tapHeight, tapHeightOptions } from "../../core/ui";
import { cropName, currentSeason, useCrops } from "../fieldwork";
import { hiddenColor, hiddenPct, ramps, type SatelliteScale } from "./colors";
import type { SatelliteState } from "./useSatellite";

const problem = (err: unknown) => (err instanceof ApiError && err.code === "satellite_busy" ? "satellite.busy" : "satellite.unavailable");

/** Seasons whose window has started: this one and five before it. */
const seasons = () =>
  Array.from({ length: 6 }, (_, i) => currentSeason() - i).filter((y) => satelliteWindow(y).from <= todayStr());

/** Under the field's map while a satellite layer is on: the date, the legend and what the colours mean. */
export function SatellitePanel({ sat, fieldId }: { sat: SatelliteState; fieldId: string }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const crops = useCrops({ season: sat.season, fieldId });
  const num = useMemo(() => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), [locale]);
  if (!sat.on) return null;

  const index = sat.prefs.index!;
  const d = sat.dates.data;
  const { layer, range, image } = sat;
  const cropText = crops.data?.length ? crops.data.map((c) => cropName(t, c)).join(", ") : t("satellite.noCrop");

  return (
    <Card className="grid grid-cols-1 gap-3 p-3 sm:p-4" data-testid="satellite-panel">
      <div className="flex items-start gap-2">
        <Segmented
          className={`flex-1 ${tapHeightOptions}`}
          label={t("satellite.layers")}
          value={index}
          onChange={(v) => sat.setPrefs({ index: v })}
          options={satelliteIndices.map((id) => ({ value: id, label: t(`satellite.short.${id}`) }))}
        />
        <IconButton label={t("satellite.close")} onClick={() => sat.dataLayers.onChange(null)}>
          <X size={18} aria-hidden />
        </IconButton>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Select value={sat.season} onChange={(e) => sat.setSeason(Number(e.target.value))} aria-label={t("satellite.season")} className="w-auto min-w-36">
          {seasons().map((y) => (
            <option key={y} value={y}>
              {t("fieldwork.season", { year: y })}
            </option>
          ))}
        </Select>
        <span className="text-sm text-muted">{t("satellite.crop", { name: cropText })}</span>
      </div>

      <DateList sat={sat} />

      {d?.status === "too_large" && <p className="text-sm font-semibold text-warn">{t("satellite.tooLarge")}</p>}
      {d?.status === "too_small" && <p className="text-sm font-semibold text-warn">{t("satellite.tooSmall")}</p>}

      {sat.sceneId && image.isPending && (
        <div className="flex items-center gap-2 text-sm text-muted" role="status">
          <Spinner className="size-4" /> {t("satellite.loading")}
        </div>
      )}
      {image.error && <p className="text-sm font-semibold text-danger">{t(problem(image.error))}</p>}

      {layer && range && image.data && (
        <div className="grid grid-cols-1 gap-2">
          <p className="text-sm font-bold">
            {t("satellite.image", { date: fmt.day(image.data.date) })}
            <span className="font-normal text-muted"> · {image.data.satellite}</span>
          </p>
          {layer.stats.pixels < SATELLITE_MIN_PIXELS ? (
            <p className="text-sm font-semibold text-warn">{t("satellite.tooSmallIndex")}</p>
          ) : (
            <>
              <Legend index={index} range={range} num={num} />
              <Segmented
                className={tapHeightOptions}
                label={t("satellite.scale")}
                value={sat.prefs.scale}
                onChange={(v: SatelliteScale) => sat.setPrefs({ scale: v })}
                options={(["field", "fixed"] as const).map((s) => ({ value: s, label: t(`satellite.scale.${s}`) }))}
              />
              <div className="grid gap-1 text-sm">
                {layer.stats.mean !== null && <p className="font-semibold">{t("satellite.average", { value: num.format(layer.stats.mean) })}</p>}
                {hiddenPct(layer) > 0 && (
                  <p className="flex items-center gap-2 text-muted">
                    <span className="inline-block size-3.5 shrink-0 rounded-sm border border-line" style={{ background: `repeating-linear-gradient(135deg, ${hiddenColor} 0 3px, #555 3px 4px)` }} aria-hidden />
                    {t("satellite.hidden", { pct: hiddenPct(layer) })}
                  </p>
                )}
                {layer.stats.pixels < SATELLITE_FEW_PIXELS && <p className="font-semibold text-warn">{t("satellite.fewPixels", { n: layer.stats.pixels })}</p>}
                <p className="text-muted" aria-live="polite">
                  {!sat.pointValue
                    ? t("satellite.pointHint")
                    : "outside" in sat.pointValue
                      ? t("satellite.pointOutside")
                      : sat.pointValue.value === null
                        ? t("satellite.pointHidden")
                        : t("satellite.point", { value: num.format(sat.pointValue.value) })}
                </p>
              </div>
            </>
          )}
        </div>
      )}

      <details className="group rounded-control border border-line px-3">
        <summary className="flex min-h-tap cursor-pointer items-center text-sm font-semibold">{t("satellite.help.title")}</summary>
        <div className="grid gap-2 pb-3 text-sm text-muted">
          <p>{t(`satellite.help.${index}`)}</p>
          <p>{t(sat.prefs.scale === "field" ? "satellite.help.field" : "satellite.help.fixed")}</p>
          <p>{t("satellite.help.hidden")}</p>
          <p>{t("satellite.help.source")}</p>
        </div>
      </details>
      {image.data && <p className="text-xs text-muted">{t("satellite.attribution", { year: image.data.date.slice(0, 4) })}</p>}
    </Card>
  );
}

function DateList({ sat }: { sat: SatelliteState }) {
  const t = useT();
  const fmt = useFmt();
  const d = sat.dates.data;
  if (sat.dates.error) return <p className="text-sm font-semibold text-danger">{t(problem(sat.dates.error))}</p>;
  if (!d) return <Skeleton className="h-11 rounded-control" />;
  if (d.status !== "ok") return null;
  return (
    <div className="grid grid-cols-1 gap-1.5">
      {d.dates.length > 0 && (
        <div role="group" aria-label={t("satellite.dates")} className="relative -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {d.dates.map((x) => {
            const partly = x.clearPct < SATELLITE_MOSTLY_CLEAR * 100;
            return (
              <Chip key={x.sceneId} active={x.sceneId === sat.sceneId} onClick={() => sat.pick(x.sceneId)} className={`shrink-0 ${tapHeight}`}>
                {fmt.day(x.date)}
                {partly && (
                  <>
                    <CloudSun size={15} aria-hidden />
                    <span className="sr-only">{t("satellite.partly", { pct: x.clearPct })}</span>
                  </>
                )}
              </Chip>
            );
          })}
        </div>
      )}
      {d.pending > 0 && (
        <p className="flex items-center gap-2 text-sm text-muted" role="status">
          <Spinner className="size-4" /> {t("satellite.checking", { n: d.pending })}
        </p>
      )}
      {!d.dates.length && !d.pending && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-semibold">{t(d.from > d.to ? "satellite.noDatesYet" : "satellite.noDates", { season: t("fieldwork.season", { year: d.season }) })}</p>
          {satelliteWindow(d.season - 1).from >= "2017-08-01" && (
            <Button size="sm" className={tapHeight} onClick={() => sat.setSeason(d.season - 1)}>
              {t("satellite.previousSeason")}
            </Button>
          )}
        </div>
      )}
      {d.cloudy > 0 && <p className="text-xs text-muted">{t("satellite.cloudyDates", { n: d.cloudy })}</p>}
      {d.failed > 0 && <p className="text-xs text-muted">{t("satellite.failedDates", { n: d.failed })}</p>}
    </div>
  );
}

function Legend({ index, range, num }: { index: SatelliteIndex; range: [number, number]; num: Intl.NumberFormat }) {
  const t = useT();
  const [lo, hi] = range;
  return (
    <div className="grid gap-1" data-testid="satellite-legend">
      <p className="text-xs font-bold uppercase tracking-wide text-muted">{t(`satellite.index.${index}`)}</p>
      <div className="h-3.5 rounded-full border border-line" style={{ background: `linear-gradient(to right, ${ramps[index].join(", ")})` }} aria-hidden />
      <div className="flex justify-between text-xs font-semibold tabular-nums">
        <span>{num.format(lo)}</span>
        <span>{num.format((lo + hi) / 2)}</span>
        <span>{num.format(hi)}</span>
      </div>
      <div className="flex justify-between text-xs text-muted">
        <span>← {t(`satellite.low.${index}`)}</span>
        <span>{t(`satellite.high.${index}`)} →</span>
      </div>
    </div>
  );
}

/** For a field page without an outline: why there is no satellite map. */
export function SatelliteNoOutline() {
  const t = useT();
  return <p className="text-sm text-muted">{t("satellite.noOutline")}</p>;
}
