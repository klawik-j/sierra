import { useState } from "react";
import { Link } from "react-router";
import { fieldAreaIn, type FieldDto } from "@sierra/shared";
import { buttonClass, Card, Chip, tapHeight } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { cropName, useCrops } from "../fieldwork";
import { AreaFigures, LpisLetter, pctText, signedHa } from "./parts";
import { areaDifference, cropMismatch, declaredOn, mainCrops, seasonsOf } from "./plan";
import { useLpisParcels } from "./queries";

/**
 * The field's agricultural parcels of the area-aid application: what was declared (letters, crop, area) against the
 * field's area in Sierra for that season, with the difference. Nothing is shown when no application was imported.
 */
export function FieldLpis({ fieldId, land }: { fieldId: string; land: FieldDto }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const parcels = useLpisParcels({ fieldId });
  const crops = useCrops({ fieldId });
  const seasons = seasonsOf(parcels.data ?? []);
  const [picked, setPicked] = useState<number | null>(null);
  const season = picked !== null && seasons.includes(picked) ? picked : seasons[0];
  if (season === undefined) return null;
  const decl = declaredOn(parcels.data!, fieldId, season)!;
  const sierra = fieldAreaIn(land, season);
  const diff = areaDifference(decl.declaredHa, sierra);
  const sierraCrops = mainCrops(crops.data ?? [], season).get(fieldId);
  const mismatch = decl.crops.some((c) => cropMismatch(c, sierraCrops));

  return (
    <Card className="grid grid-cols-1 gap-3 p-4" aria-label={t("lpis.field.title", { year: season })}>
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-xs font-bold uppercase tracking-wide text-muted">{t("lpis.field.title", { year: season })}</p>
        {seasons.length > 1 &&
          seasons.map((s) => (
            <Chip key={s} active={s === season} onClick={() => setPicked(s)} className={tapHeight}>
              {s}
            </Chip>
          ))}
        <Link to={`/fields/arimr?season=${season}`} className={buttonClass({ size: "sm", variant: "ghost", className: tapHeight })}>
          {t("lpis.field.open")}
        </Link>
      </div>
      <ul className="grid grid-cols-1 gap-2">
        {decl.parcels.map((p) => (
          <li key={p.id} className="flex items-center gap-2.5">
            <LpisLetter designation={p.designation} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{p.cropName ?? t("lpis.noCrop")}</span>
              {p.declaredAreaHa !== null && <span className="block text-sm text-muted">{t("lpis.declared", { area: fmt.ha(p.declaredAreaHa) })}</span>}
            </span>
          </li>
        ))}
      </ul>
      <AreaFigures
        className="shadow-none"
        items={[
          { title: t("lpis.field.declared"), value: decl.declaredHa !== null ? fmt.ha(decl.declaredHa) : "—" },
          { title: t("lpis.field.sierra"), value: sierra !== null ? fmt.ha(sierra) : "—" },
          { title: t("lpis.field.diff"), value: diff ? (diff.diffHa === 0 ? t("lpis.sameArea") : signedHa(fmt, diff.diffHa)) : "—", note: diff && diff.diffHa !== 0 ? t("lpis.field.diffNote", { pct: pctText(diff.share, locale) }) : undefined, warn: !!diff && Math.abs(diff.share) >= 0.02 },
        ]}
      />
      {mismatch && sierraCrops && <p className="text-sm font-semibold text-warn">{t("lpis.cropMismatch", { crop: sierraCrops.map((c) => cropName(t, { crop: c, name: null })).join(", ") })}</p>}
    </Card>
  );
}
