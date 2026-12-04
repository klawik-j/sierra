import { CalendarPlus, FileText, Plus, Sprout, Wheat } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router";
import { canPlanTreatment, type AssetDto } from "@sierra/shared";
import { Button, buttonClass, cx, EmptyState, Section, tapHeight } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { cropName, currentSeason } from "./labels";
import { useCrops, useTreatments, useYields } from "./queries";
import { TreatmentLog, YieldList } from "./Records";

/** The field's history by season, newest first: its crops, the treatments and the yields. */
export function FieldSeasons({ field }: { field: AssetDto }) {
  const t = useT();
  const fmt = useFmt();
  const { can, actor } = useOrg();
  const forms = useForms();
  const crops = useCrops({ fieldId: field.id }).data;
  const treatments = useTreatments({ fieldId: field.id }).data;
  const yields = useYields({ fieldId: field.id }).data;
  const record = can("fieldwork.record");
  const manage = can("fieldwork.manage");

  const seasons = useMemo(() => {
    const years = new Set<number>([currentSeason()]);
    for (const x of [...(crops ?? []), ...(treatments ?? []), ...(yields ?? [])]) years.add(x.season);
    return [...years].sort((a, b) => b - a);
  }, [crops, treatments, yields]);
  const empty = !!crops && !!treatments && !!yields && crops.length + treatments.length + yields.length === 0;

  return (
    <Section
      title={t("fieldwork.fieldTitle")}
      actions={
        record && (
          <>
            {canPlanTreatment(actor) && (
              <Button size="sm" className={cx(tapHeight, "min-w-tap")} icon={<CalendarPlus size={16} aria-hidden />} aria-label={t("plan.new")} onClick={() => forms.open({ kind: "treatment", preset: { fieldId: field.id, status: "planned" } })}>
                <span className="hidden sm:inline">{t("plan.new")}</span>
              </Button>
            )}
            <Button size="sm" className={cx(tapHeight, "min-w-tap")} icon={<Wheat size={16} aria-hidden />} aria-label={t("yield.new")} onClick={() => forms.open({ kind: "yield", preset: { fieldId: field.id } })}>
              <span className="hidden sm:inline">{t("yield.new")}</span>
            </Button>
            <Button size="sm" className={tapHeight} variant="primary" icon={<Plus size={16} aria-hidden />} onClick={() => forms.open({ kind: "treatment", preset: { fieldId: field.id } })}>
              {t("treatment.new")}
            </Button>
          </>
        )
      }
    >
      {empty && !manage ? (
        <EmptyState icon={<Sprout size={22} aria-hidden />} title={t("fieldwork.emptyField")} text={t("fieldwork.emptyFieldText")} />
      ) : (
        <ol className="grid grid-cols-1 gap-5">
          {seasons.map((season) => {
            const own = (crops ?? []).filter((c) => c.season === season);
            const done = (treatments ?? []).filter((x) => x.season === season);
            const got = (yields ?? []).filter((y) => y.season === season);
            return (
              <li key={season} aria-label={t("fieldwork.season", { year: season })}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-muted">{t("fieldwork.season", { year: season })}</h3>
                  {own.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={!manage}
                      onClick={() => forms.open({ kind: "crop", crop: c })}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary-soft px-3 text-sm font-bold text-primary-ink disabled:cursor-default max-lg:min-h-tap"
                    >
                      <Sprout size={15} aria-hidden />
                      {cropName(t, c)}
                      {c.variety && <span className="font-semibold opacity-75">· {c.variety}</span>}
                      {c.role === "catch" && <span className="font-semibold opacity-75">· {t("cropRole.catch")}</span>}
                      {c.areaHa && <span className="font-semibold opacity-75">· {fmt.ha(c.areaHa)}</span>}
                    </button>
                  ))}
                  {!own.length && <span className="text-sm text-muted">{t("crops.noCrop")}</span>}
                  {manage && (
                    <Button size="sm" className={tapHeight} variant="ghost" icon={<Plus size={15} aria-hidden />} onClick={() => forms.open({ kind: "crop", preset: { fieldId: field.id, season } })}>
                      {own.length ? t("crops.add") : t("crops.set")}
                    </Button>
                  )}
                  {(own.length > 0 || done.length > 0 || got.length > 0) && (
                    <Link to={`/records/fields/${field.id}?season=${season}`} className={buttonClass({ size: "sm", variant: "ghost", className: cx(tapHeight, "ml-auto") })}>
                      <FileText size={15} aria-hidden />
                      {t("crops.fieldCard")}
                    </Link>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {done.length > 0 && <TreatmentLog treatments={done} crops={crops ?? []} />}
                  {got.length > 0 && <YieldList yields={got} crops={crops ?? []} />}
                  {!done.length && !got.length && <p className="text-sm text-muted">{t("fieldwork.noTreatments")}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Section>
  );
}
