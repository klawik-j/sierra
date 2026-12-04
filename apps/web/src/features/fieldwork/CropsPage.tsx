import { CalendarClock, CalendarPlus, FileSpreadsheet, FileText, FlaskConical, Plus, ShieldCheck, SprayCan, Sprout, Wheat } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { canPlanTreatment, fieldAreaIn, type CropDto } from "@sierra/shared";
import { Button, buttonClass, Card, EmptyState, PageHeader, PageLoader, Segmented, Select, tapHeight, tapHeightOptions } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { FieldsIcon, useAssets } from "../assets";
import { useFields } from "../fields";
import { cropName, currentSeason, seasonChoices, treatmentIcons } from "./labels";
import { useCrops, useTreatments, useYields } from "./queries";
import { TreatmentLog, YieldList } from "./Records";

const views = ["fields", "treatments", "yields"] as const;
type View = (typeof views)[number];

/** `/crops`: one season across the farm: what each field grows, the treatment log and the yields. */
export function CropsPage() {
  const t = useT();
  const fmt = useFmt();
  const { can, actor } = useOrg();
  const forms = useForms();
  const [params, setParams] = useSearchParams();
  const season = Number(params.get("season")) || currentSeason();
  const view: View = (views as readonly string[]).includes(params.get("view") ?? "") ? (params.get("view") as View) : "fields";
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };

  const assets = useAssets();
  const land = useFields();
  const crops = useCrops({ season });
  const treatments = useTreatments({ season });
  const yields = useYields({ season });
  const fields = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "field"), [assets.data]);
  const cropsByField = useMemo(() => {
    const map = new Map<string, CropDto[]>();
    for (const c of crops.data ?? []) map.set(c.fieldId, [...(map.get(c.fieldId) ?? []), c]);
    return map;
  }, [crops.data]);
  const record = can("fieldwork.record");
  const manage = can("fieldwork.manage");
  const plan = canPlanTreatment(actor);
  const loaded = assets.data && crops.data && treatments.data && yields.data;

  return (
    <>
      <PageHeader
        title={t("crops.title")}
        subtitle={crops.data ? t("crops.summary", { n: cropsByField.size }) : undefined}
        actions={
          <>
            <Link to="/products" className={buttonClass()}>
              <FlaskConical size={18} aria-hidden />
              {t("nav.products")}
            </Link>
            {plan && (
              <Button icon={<CalendarPlus size={18} aria-hidden />} onClick={() => forms.open({ kind: "treatment", preset: { status: "planned" } })}>
                {t("plan.new")}
              </Button>
            )}
            {record && (
              <Button variant="primary" icon={<Plus size={19} strokeWidth={2.5} aria-hidden />} onClick={() => forms.open({ kind: "treatment" })}>
                {t("treatment.new")}
              </Button>
            )}
          </>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Select value={season} onChange={(e) => set("season", e.target.value)} aria-label={t("crops.season")} className="w-auto min-w-40">
          {seasonChoices([season]).map((y) => (
            <option key={y} value={y}>
              {t("fieldwork.season", { year: y })}
            </option>
          ))}
        </Select>
        <Segmented className={tapHeightOptions} label={t("crops.title")} value={view} onChange={(v) => set("view", v)} options={views.map((v) => ({ value: v, label: t(`crops.tab.${v}`) }))} />
      </div>

      {!loaded ? (
        <PageLoader />
      ) : view === "fields" ? (
        fields.length === 0 ? (
          <EmptyState icon={<FieldsIcon size={22} aria-hidden />} title={t("crops.noFields")} text={t("crops.noFieldsText")} />
        ) : (
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {fields.map((f) => {
              const own = cropsByField.get(f.id) ?? [];
              const fieldLand = land.data?.find((l) => l.assetId === f.id);
              const area = fieldLand && fieldAreaIn(fieldLand, season);
              const done = (treatments.data ?? []).filter((x) => x.fieldId === f.id && x.status === "done");
              const planned = (treatments.data ?? []).filter((x) => x.fieldId === f.id && x.status === "planned").length;
              const last = done[0];
              const LastIcon = last ? treatmentIcons[last.kind] : null;
              return (
                <li key={f.id}>
                  <Card className="flex h-full flex-col gap-2.5 p-4">
                    <div className="flex items-baseline gap-2">
                      <Link to={`/assets/${f.id}`} className="-my-2.5 min-w-0 flex-1 truncate py-2.5 text-base font-bold hover:underline">
                        {f.name}
                      </Link>
                      {area && <span className="shrink-0 text-sm text-muted">{fmt.ha(area)}</span>}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {own.length ? (
                        own.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            disabled={!manage}
                            onClick={() => forms.open({ kind: "crop", crop: c })}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary-soft px-3 text-sm font-bold text-primary-ink disabled:cursor-default max-lg:min-h-tap"
                          >
                            <Sprout size={15} aria-hidden />
                            {cropName(t, c)}
                            {c.role === "catch" && <span className="font-semibold opacity-75">· {t("cropRole.catch")}</span>}
                            {c.areaHa && <span className="font-semibold opacity-75">· {fmt.ha(c.areaHa)}</span>}
                          </button>
                        ))
                      ) : (
                        <span className="text-sm text-muted">{t("crops.noCrop")}</span>
                      )}
                    </div>
                    {last && LastIcon && (
                      <p className="flex items-center gap-1.5 text-sm text-muted">
                        <LastIcon size={15} aria-hidden />
                        {t(`treatmentKind.${last.kind}`)} · {fmt.day(last.date)}
                        {done.length > 1 && <span>(+{done.length - 1})</span>}
                      </p>
                    )}
                    {planned > 0 && (
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-info">
                        <CalendarClock size={15} aria-hidden />
                        {t("plan.plannedCount", { n: planned })}
                      </p>
                    )}
                    <div className="mt-auto flex flex-wrap gap-2 pt-1">
                      {manage && (
                        <Button size="sm" className={tapHeight} variant={own.length ? "ghost" : "soft"} icon={<Sprout size={16} aria-hidden />} onClick={() => forms.open({ kind: "crop", preset: { fieldId: f.id, season } })}>
                          {own.length ? t("crops.add") : t("crops.set")}
                        </Button>
                      )}
                      {record && (
                        <Button size="sm" className={tapHeight} icon={<Plus size={16} aria-hidden />} onClick={() => forms.open({ kind: "treatment", preset: { fieldId: f.id } })}>
                          {t("treatment.new")}
                        </Button>
                      )}
                      <Link to={`/records/fields/${f.id}?season=${season}`} className={buttonClass({ size: "sm", variant: "ghost", className: tapHeight })}>
                        <FileText size={16} aria-hidden />
                        {t("crops.fieldCard")}
                      </Link>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )
      ) : view === "treatments" ? (
        treatments.data!.length ? (
          <div className="grid grid-cols-1 gap-3">
            <div className="flex flex-wrap gap-2">
              <Link to={`/records/treatments?season=${season}`} className={buttonClass({ size: "sm", className: tapHeight })}>
                <FileSpreadsheet size={16} aria-hidden />
                {t("crops.exportList")}
              </Link>
              <Link to={`/records/protection?season=${season}`} className={buttonClass({ size: "sm", className: tapHeight })}>
                <ShieldCheck size={16} aria-hidden />
                {t("crops.protectionRecord")}
              </Link>
            </div>
            <TreatmentLog treatments={treatments.data!} crops={crops.data!} showField />
          </div>
        ) : (
          <EmptyState
            icon={<SprayCan size={22} aria-hidden />}
            title={t("fieldwork.noTreatments")}
            text={t("plan.emptyText")}
            action={
              record && (
                <div className="flex flex-wrap justify-center gap-2">
                  {plan && (
                    <Button icon={<CalendarPlus size={17} aria-hidden />} onClick={() => forms.open({ kind: "treatment", preset: { status: "planned" } })}>
                      {t("plan.new")}
                    </Button>
                  )}
                  <Button variant="primary" icon={<Plus size={17} aria-hidden />} onClick={() => forms.open({ kind: "treatment" })}>
                    {t("treatment.new")}
                  </Button>
                </div>
              )
            }
          />
        )
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {record && (
            <div>
              <Button icon={<Wheat size={17} aria-hidden />} onClick={() => forms.open({ kind: "yield" })}>
                {t("yield.new")}
              </Button>
            </div>
          )}
          {yields.data!.length ? <YieldList yields={yields.data!} crops={crops.data!} showField /> : <EmptyState title={t("fieldwork.noYields")} />}
        </div>
      )}
    </>
  );
}
