import { Ban, Pencil, Plus } from "lucide-react";
import { Link } from "react-router";
import type { FieldDetailDto } from "@sierra/shared";
import { buttonClass, iconButtonClass, tapHeight } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";

/** The areas of a field that are not treated, with what they take off the treated area. */
export function FieldExclusions({ fieldId, land, manage }: { fieldId: string; land: FieldDetailDto; manage: boolean }) {
  const t = useT();
  const fmt = useFmt();
  if (!land.exclusions.length && !manage) return null;
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="min-w-0 flex-1 text-sm font-bold">
          {t("geo.exclusions")} {land.exclusions.length > 0 && <span className="font-semibold text-muted">· {fmt.ha(land.excludedAreaHa)}</span>}
        </h3>
        {manage && (
          <Link to={`/fields/${fieldId}/exclusion`} className={buttonClass({ size: "sm", className: tapHeight })}>
            <Plus size={16} aria-hidden />
            {t("geo.exclusion.add")}
          </Link>
        )}
      </div>
      {land.exclusions.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
          {land.exclusions.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2 pl-4 pr-1.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#f97316]/15 text-[#c2410c] dark:text-[#fdba74]" aria-hidden>
                <Ban size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{e.name}</span>
                <span className="block text-sm text-muted">{[e.kind === "buffer" ? t("geo.exclusion.strip", { width: fmt.number(e.widthM ?? 0) }) : t("geo.exclusion.kind.area"), fmt.ha(e.areaHa)].join(" · ")}</span>
              </span>
              {manage && (
                <Link to={`/fields/${fieldId}/exclusion?id=${e.id}`} className={iconButtonClass()} aria-label={t("geo.exclusion.editOne", { name: e.name })} title={t("common.edit")}>
                  <Pencil size={16} aria-hidden />
                </Link>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{t("geo.exclusions.none")}</p>
      )}
    </div>
  );
}
