import { AlertTriangle, Check, ChevronDown, ShieldCheck, X } from "lucide-react";
import { ecoDiversity, gaec7, hintLevel, type AreaCrop, type RotationField, type RotationHint } from "@sierra/shared";
import { Badge, Card, cx } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import type { CropArea } from "./grid";
import { HintDisclaimer, HintItem } from "./CellSheet";
import { AreaBar, AreaLegend } from "./SeasonParts";

/** GAEC 7 is checked from the 2025 claim year: the rules before differed. */
export const GAEC_CHECKED_FROM = 2025;
/** The last claim year whose rules are published; later seasons are checked by them. */
export const RULES_YEAR = 2026;

const pct = (share: number) => `${Math.round(share * 100)}%`;

function Line({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  const Icon = ok ? Check : X;
  return (
    <li className="flex gap-2">
      <Icon size={16} className={cx("mt-0.5 shrink-0", ok ? "text-primary" : "text-danger")} aria-label={ok ? "✓" : "✗"} />
      <span>{children}</span>
    </li>
  );
}

/**
 * The chosen season at a glance: hectares per crop, and how the season's arable land stands against GAEC 7 and the
 * eco-scheme practice "Zróżnicowana struktura upraw", with the season's hints, all explained and marked as hints.
 */
export function SeasonCard({ season, areas, fields, crops, hints, fieldName }: { season: number; areas: readonly CropArea[]; fields: readonly RotationField[]; crops: readonly AreaCrop[]; hints: readonly RotationHint[]; fieldName: (id: string) => string }) {
  const t = useT();
  const fmt = useFmt();
  const total = areas.reduce((sum, a) => sum + a.areaHa, 0);
  const gaec = gaec7(fields, crops, season);
  const eco = ecoDiversity(fields, crops, season);
  const own = hints.filter((h) => h.season === season);
  const warnings = own.filter((h) => hintLevel(h) === "warn").length;
  const checked = season >= GAEC_CHECKED_FROM && gaec.arableHa > 0;
  const known = gaec.knownHa > 0;

  return (
    <Card className="grid gap-3 p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg font-bold">{t("fieldwork.season", { year: season })}</h2>
        {total > 0 && <span className="text-sm font-semibold text-muted">{t("rotation.cropped", { area: fmt.ha(total) })}</span>}
      </div>
      <AreaBar areas={areas} className="h-3.5" />
      <AreaLegend areas={areas} />
      <details className="group rounded-control border border-line">
        <summary className="flex min-h-tap cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2 lg:min-h-10 [&::-webkit-details-marker]:hidden">
          <ShieldCheck size={18} className="text-muted" aria-hidden />
          <span className="font-bold">{t("rotation.rules")}</span>
          {checked && known && <Badge tone={gaec.exempt ? "muted" : gaec.ok ? "primary" : "warn"}>{gaec.exempt ? t("rotation.gaec.exemptShort") : gaec.ok ? t("rotation.gaec.okShort") : t("rotation.gaec.failShort")}</Badge>}
          {season >= 2023 && known && eco.ok && <Badge tone="primary">{t("rotation.eco.okShort")}</Badge>}
          {own.length > 0 && (
            <Badge tone={warnings ? "warn" : "info"} icon={<AlertTriangle size={12} aria-hidden />}>
              {t("rotation.hintCount", { n: own.length })}
            </Badge>
          )}
          <ChevronDown size={18} className="ml-auto text-muted transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="grid gap-4 border-t border-line p-3 text-sm">
          {!known ? (
            <p className="text-muted">{t("rotation.rulesNoCrops")}</p>
          ) : (
            <>
              <section className="grid gap-1.5">
                <h3 className="font-bold">{t("rotation.gaec.title")}</h3>
                {!checked ? (
                  <p className="text-muted">{gaec.arableHa ? t("rotation.gaec.before", { year: GAEC_CHECKED_FROM }) : t("rotation.gaec.noArable")}</p>
                ) : gaec.exempt ? (
                  <p>{t(`rotation.gaec.exempt.${gaec.exempt}`, { area: fmt.ha(gaec.arableHa) })}</p>
                ) : (
                  <ul className="grid gap-1">
                    <Line ok={gaec.rotation.changedOk}>{gaec.rotation.share === null ? t("rotation.gaec.changedUnknown") : t("rotation.gaec.changed", { share: pct(gaec.rotation.share), area: fmt.ha(gaec.rotation.changedHa) })}</Line>
                    <Line ok={!gaec.rotation.repeatFieldIds.length}>{gaec.rotation.repeatFieldIds.length ? t("rotation.gaec.repeat", { fields: gaec.rotation.repeatFieldIds.map(fieldName).join(", ") }) : t("rotation.gaec.noRepeat")}</Line>
                    {!gaec.rotation.ok && (
                      <Line ok={gaec.diversification.ok}>
                        {t("rotation.gaec.diversification", { n: gaec.diversification.crops, min: gaec.diversification.minCrops, main: pct(gaec.diversification.mainShare) })}
                        {gaec.diversification.maxTwoShare !== null && ` ${t("rotation.gaec.twoMain", { two: pct(gaec.diversification.twoShare) })}`}
                      </Line>
                    )}
                    <li className={cx("font-semibold", gaec.ok ? "text-primary-ink" : "text-warn")}>{gaec.ok ? (gaec.rotation.ok ? t("rotation.gaec.okRotation") : t("rotation.gaec.okDiversification")) : t("rotation.gaec.fail")}</li>
                  </ul>
                )}
                {checked && gaec.unknownHa > 0.005 && <p className="text-muted">{t("rotation.unknownLand", { area: fmt.ha(gaec.unknownHa) })}</p>}
                {checked && season > RULES_YEAR && <p className="text-muted">{t("rotation.gaec.future", { year: RULES_YEAR })}</p>}
              </section>
              {season >= 2023 && (
                <section className="grid gap-1.5">
                  <h3 className="font-bold">{t("rotation.eco.title")}</h3>
                  <ul className="grid gap-1">
                    {eco.checks.map((c) => (
                      <Line key={c.check} ok={c.ok}>
                        {t(`rotation.eco.${c.check}`, { n: c.value, share: pct(c.value) })}
                      </Line>
                    ))}
                  </ul>
                  <p className="text-muted">{t("rotation.eco.note")}</p>
                </section>
              )}
            </>
          )}
          {own.length > 0 && (
            <section className="grid gap-1.5">
              <h3 className="font-bold">{t("rotation.fieldHints")}</h3>
              <ul className="grid gap-2">
                {own.map((h, i) => (
                  <HintItem key={i} hint={h} field={fieldName(h.fieldId)} />
                ))}
              </ul>
            </section>
          )}
          <HintDisclaimer />
        </div>
      </details>
    </Card>
  );
}
