import { ListFilter, SprayCan, X } from "lucide-react";
import { useMemo } from "react";
import { useSearchParams } from "react-router";
import { treatmentKinds, treatmentStatuses, type CropCode, type TreatmentKind, type TreatmentStatus } from "@sierra/shared";
import { Badge, Button, Card, EmptyState, Field, Input, PageHeader, PageLoader, Select } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useOrgQuery } from "../../core/queries";
import { useAssets } from "../assets";
import { cropName, currentSeason, seasonChoices, treatmentIcons, useCrops } from "../fieldwork";
import { treatmentProductsText } from "./pdfModel";
import { BackLink, DownloadButtons } from "./RecordParts";
import { filterKeys, filterTreatments, treatmentTable, type TreatmentFilter } from "./treatmentList";
import { useRecordFiles } from "./useRecordFiles";

/** `/records/treatments`: the season's treatment log, filtered, as a spreadsheet. */
export function TreatmentListPage() {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const { member } = useOrg();
  const [params, setParams] = useSearchParams();
  const season = Number(params.get("season")) || currentSeason();
  const filter: TreatmentFilter = Object.fromEntries(filterKeys.flatMap((k) => (params.get(k) ? [[k, params.get(k)]] : [])));
  const treatments = useOrgQuery("/treatments", [{ season: String(season) }]);
  const crops = useCrops({ season });
  const machines = useAssets().data;
  const files = useRecordFiles();
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const all = useMemo(() => treatments.data ?? [], [treatments.data]);
  const options = useMemo(() => {
    const fields = new Map<string, string>();
    const products = new Map<string, string>();
    const people = new Set<string>();
    for (const x of all) {
      fields.set(x.fieldId, x.fieldName);
      for (const l of x.products) products.set(l.productId, l.productName);
      if (x.performedBy) people.add(x.performedBy);
    }
    const sort = (m: Map<string, string>) => [...m].sort((a, b) => a[1].localeCompare(b[1]));
    return { fields: sort(fields), products: sort(products), people: [...people] };
  }, [all]);
  const cropCodes = [...new Set((crops.data ?? []).map((c) => c.crop))];
  const list = filterTreatments(all, crops.data ?? [], filter);
  const names = {
    person: (id: string) => member(id)?.name ?? null,
    machine: (id: string) => machines?.find((m) => m.id === id)?.name ?? null,
  };
  const area = list.reduce((sum, x) => sum + x.areaHa, 0);
  const active = filterKeys.filter((k) => filter[k]).length;

  return (
    <div className="max-w-content">
      <BackLink />
      <PageHeader title={t("list.title")} subtitle={t("list.subtitle")} />
      <Card className="mb-4 p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <ListFilter size={18} className="text-muted" aria-hidden />
          <h2 className="font-bold">{t("list.filters")}</h2>
          {active > 0 && (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto max-lg:min-h-tap"
              icon={<X size={15} aria-hidden />}
              onClick={() => {
                const next = new URLSearchParams({ season: String(season) });
                setParams(next, { replace: true });
              }}
            >
              {t("list.clear")}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={t("crops.season")}>
            <Select value={season} onChange={(e) => set("season", e.target.value)}>
              {seasonChoices([season]).map((y) => (
                <option key={y} value={y}>
                  {t("fieldwork.season", { year: y })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("rec.col.field")}>
            <Select value={filter.fieldId ?? ""} onChange={(e) => set("fieldId", e.target.value)}>
              <option value="">{t("recUi.allFields")}</option>
              {options.fields.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("rec.col.crop")}>
            <Select value={filter.crop ?? ""} onChange={(e) => set("crop", e.target.value)}>
              <option value="">{t("common.all")}</option>
              {cropCodes.map((c) => (
                <option key={c} value={c}>
                  {cropName(t, { crop: c as CropCode, name: null })}
                </option>
              ))}
              <option value="none">{t("list.noCrop")}</option>
            </Select>
          </Field>
          <Field label={t("list.col.kind")}>
            <Select value={filter.kind ?? ""} onChange={(e) => set("kind", e.target.value)}>
              <option value="">{t("common.all")}</option>
              {treatmentKinds.map((k: TreatmentKind) => (
                <option key={k} value={k}>
                  {t(`treatmentKind.${k}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("list.col.product")}>
            <Select value={filter.productId ?? ""} onChange={(e) => set("productId", e.target.value)}>
              <option value="">{t("common.all")}</option>
              {options.products.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("rec.col.performer")}>
            <Select value={filter.performedBy ?? ""} onChange={(e) => set("performedBy", e.target.value)}>
              <option value="">{t("common.all")}</option>
              {options.people.map((id) => (
                <option key={id} value={id}>
                  {member(id)?.name ?? "—"}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("list.col.status")}>
            <Select value={filter.status ?? ""} onChange={(e) => set("status", e.target.value)}>
              <option value="">{t("common.all")}</option>
              {treatmentStatuses.map((s: TreatmentStatus) => (
                <option key={s} value={s}>
                  {t(`treatmentStatus.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-2 sm:col-span-2">
            <Field label={t("rec.from")}>
              <Input type="date" value={filter.from ?? ""} onChange={(e) => set("from", e.target.value)} />
            </Field>
            <Field label={t("rec.to")}>
              <Input type="date" value={filter.to ?? ""} onChange={(e) => set("to", e.target.value)} />
            </Field>
          </div>
        </div>
      </Card>

      {!treatments.data || !crops.data ? (
        <PageLoader />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          <Card className="flex flex-wrap items-center gap-3 p-4">
            <p className="min-w-0 flex-1 basis-56 font-bold" role="status">
              {t("list.count", { n: list.length })}
              <span className="font-normal text-muted"> · {fmt.ha(area)}</span>
            </p>
            <DownloadButtons formats={["xlsx", "csv"]} disabled={!list.length} onDownload={(f) => files.treatments(f as "xlsx" | "csv", treatmentTable(list, crops.data!, t, names, filter.productId), season)} />
          </Card>
          {!list.length ? (
            <EmptyState icon={<SprayCan size={22} aria-hidden />} title={t("list.empty")} text={active ? t("list.emptyFiltered") : undefined} />
          ) : (
            <ol className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
              {list.map((x) => {
                const Icon = treatmentIcons[x.kind];
                const crop = x.cropId ? crops.data!.find((c) => c.id === x.cropId) : undefined;
                return (
                  <li key={x.id} className="flex gap-3 px-4 py-3">
                    <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-control bg-surface-2 text-muted">
                      <Icon size={17} aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-bold">{t(`treatmentKind.${x.kind}`)}</span>
                        <span className="font-semibold">{x.fieldName}</span>
                        <span className="text-muted">
                          {fmt.day(x.date)} · {fmt.ha(x.areaHa)}
                          {crop && ` · ${cropName(t, crop)}`}
                        </span>
                        {x.status === "planned" && <Badge tone="info">{t("treatmentStatus.planned")}</Badge>}
                      </p>
                      {x.products.length > 0 && <p className="whitespace-pre-line text-muted">{treatmentProductsText(t, locale, { products: x.products.filter((l) => !filter.productId || l.productId === filter.productId) })}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
