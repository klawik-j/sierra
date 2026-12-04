import { Camera, FileText, Sprout, Wheat } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { FieldCardDto } from "@sierra/shared";
import { Badge, Card, EmptyState, PageHeader, PageLoader, Select, Toggle } from "../../core/ui";
import { useFmt } from "../../core/format";
import { label, useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useOrgApi } from "../../core/queries";
import { useAssets } from "../assets";
import { cropName, currentSeason, seasonChoices, treatmentIcons } from "../fieldwork";
import { cardAreaBasis, treatmentProductsText } from "./pdfModel";
import { decimal } from "./protection";
import { useFieldCard } from "./queries";
import { BackLink, DownloadButtons } from "./RecordParts";
import { preloadPdf, useRecordFiles } from "./useRecordFiles";

/** `/records/fields/:fieldId?season=`: a field's card for a season, on screen as it prints, and as a PDF. */
export function FieldCardPage() {
  const t = useT();
  const { fieldId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const season = Number(params.get("season")) || currentSeason();
  const withPhotos = params.get("photos") !== "0";
  const card = useFieldCard(fieldId, season);
  const fields = (useAssets().data ?? []).filter((a) => a.kind === "field");
  const files = useRecordFiles();
  useEffect(preloadPdf, []);
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };

  return (
    <div className="max-w-reading">
      <BackLink />
      <PageHeader title={card.data ? t("card.titleOf", { field: card.data.field.name }) : t("card.title")} subtitle={t("fieldwork.season", { year: season })} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {fields.length > 1 && (
          <Select aria-label={t("card.field")} value={fieldId} className="w-auto min-w-44" onChange={(e) => navigate(`/records/fields/${e.target.value}?season=${season}`, { replace: true })}>
            {!fields.some((f) => f.id === fieldId) && card.data && <option value={fieldId}>{card.data.field.name}</option>}
            {fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        )}
        <Select aria-label={t("crops.season")} value={season} className="w-auto min-w-36" onChange={(e) => set("season", e.target.value)}>
          {seasonChoices([season]).map((y) => (
            <option key={y} value={y}>
              {t("fieldwork.season", { year: y })}
            </option>
          ))}
        </Select>
      </div>
      {card.isError ? (
        <EmptyState title={t("card.notFound")} action={<Link to="/records">{t("nav.records")}</Link>} />
      ) : !card.data ? (
        <PageLoader />
      ) : (
        <div className="grid grid-cols-1 gap-4">
          <Card className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1 basis-56">
              {card.data.photos.length > 0 ? <Toggle checked={withPhotos} onChange={(v) => set("photos", v ? "1" : "0")} label={t("card.withPhotos", { n: card.data.photos.length })} /> : <p className="text-sm text-muted">{t("card.pdfHint")}</p>}
            </div>
            <DownloadButtons formats={["pdf"]} onDownload={() => files.fieldCard(card.data!, withPhotos)} />
          </Card>
          <FieldCardView card={card.data} withPhotos={withPhotos} />
        </div>
      )}
    </div>
  );
}

function Block({ title, icon, children, count }: { title: string; icon?: ReactNode; children: ReactNode; count?: number }) {
  return (
    <section className="border-t border-line pt-4 first:border-0 first:pt-0">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted">
        {icon}
        {title}
        {count !== undefined && <span className="rounded-full bg-surface-3 px-2 text-xs leading-5">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

function FieldCardView({ card, withPhotos }: { card: FieldCardDto; withPhotos: boolean }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const { member } = useOrg();
  const orgApi = useOrgApi();
  const f = card.field;
  const crops = new Map(card.crops.map((c) => [c.id, c]));
  const none = (text: string) => <p className="text-sm text-muted">{text}</p>;
  return (
    <Card className="grid grid-cols-1 gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <span className="h-1.5 w-10 rounded-full bg-primary" aria-hidden />
        {f.deleted && <Badge tone="muted">{t("card.deleted")}</Badge>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        {[
          [t("card.area"), f.areaHa === null ? "—" : fmt.ha(f.areaHa), cardAreaBasis(t, card)],
          [t("card.type"), label(t, "assetType", f.type), null],
          [t("card.parcelsArea"), f.parcelsAreaHa === null ? "—" : fmt.ha(f.parcelsAreaHa), f.parcelsAreaHa === null ? null : f.parcelsAreaOfficial ? t("fields.area.official") : t("fields.area.partlyComputed")],
          [t("fields.soilClasses"), f.soilClasses.join(", ") || "—", null],
        ].map(([k, v, hint]) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs font-semibold text-muted">{k}</dt>
            <dd className="font-bold">{v}</dd>
            {hint && <dd className="text-xs text-muted">{hint}</dd>}
          </div>
        ))}
      </dl>

      {card.lpis.length > 0 && (
        <Block title={t("card.lpis", { year: card.season })} count={card.lpis.length}>
          <ul className="grid grid-cols-1 gap-1.5 text-sm">
            {card.lpis.map((l) => (
              <li key={l.designation} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-bold">{l.designation}</span>
                <span className="text-muted">{l.cropName ?? "—"}</span>
                <span className="ml-auto tabular-nums">{l.declaredAreaHa !== null ? fmt.ha(l.declaredAreaHa) : "—"}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      <Block title={t("card.parcels")} count={card.parcels.length}>
        {card.parcels.length ? (
          <ul className="grid grid-cols-1 gap-1.5 text-sm">
            {card.parcels.map((p) => (
              <li key={p.teryt} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-semibold tabular-nums">{p.teryt}</span>
                <span className="text-muted">{[p.precinct, p.commune].filter(Boolean).join(", ")}</span>
                <span className="ml-auto tabular-nums">{fmt.ha(p.areaHa)}</span>
                {p.soilClasses.length > 0 && <span className="w-full text-xs text-muted">{p.soilClasses.join(", ")}</span>}
              </li>
            ))}
          </ul>
        ) : (
          none(t("card.noParcels"))
        )}
      </Block>

      <Block title={t("card.crops")} icon={<Sprout size={15} aria-hidden />}>
        {card.crops.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {card.crops.map((c) => (
              <li key={c.id} className="rounded-full bg-primary-soft px-3 py-1.5 text-sm font-bold text-primary-ink">
                {cropName(t, c)}
                {c.variety && <span className="font-semibold opacity-75"> · {c.variety}</span>}
                {c.role === "catch" && <span className="font-semibold opacity-75"> · {t("cropRole.catch")}</span>}
                {c.areaHa && <span className="font-semibold opacity-75"> · {fmt.ha(c.areaHa)}</span>}
                {c.eppoCode && <span className="font-semibold opacity-75"> · {c.eppoCode}</span>}
              </li>
            ))}
          </ul>
        ) : (
          none(t("card.noCrops"))
        )}
      </Block>

      <Block title={t("card.treatments")} count={card.treatments.length}>
        {card.treatments.length ? (
          <ol className="grid grid-cols-1 divide-y divide-line">
            {card.treatments.map((x) => {
              const Icon = treatmentIcons[x.kind];
              const crop = x.cropId ? crops.get(x.cropId) : undefined;
              return (
                <li key={x.id} className="flex gap-3 py-2.5 first:pt-0">
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-control bg-surface-2 text-muted">
                    <Icon size={16} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-bold">{t(`treatmentKind.${x.kind}`)}</span>
                      <span className="text-muted">
                        {fmt.day(x.date)}
                        {x.startTime && ` · ${x.startTime}`} · {fmt.ha(x.areaHa)}
                      </span>
                    </p>
                    {x.products.length > 0 && <p className="whitespace-pre-line">{treatmentProductsText(t, locale, x)}</p>}
                    <p className="text-muted">
                      {[crop ? cropName(t, crop) : "", x.bbch !== null ? `BBCH ${x.bbch}` : "", x.reason ? `${t("card.reason")}: ${x.reason}` : "", x.waterLPerHa ? `${t("card.water")}: ${decimal(x.waterLPerHa, locale)} l/ha` : "", x.performedBy ? (member(x.performedBy)?.name ?? "") : ""]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          none(t("card.noTreatments"))
        )}
      </Block>

      <Block title={t("card.yields")} icon={<Wheat size={15} aria-hidden />}>
        {card.yields.length ? (
          <ul className="grid grid-cols-1 gap-1.5 text-sm">
            {card.yields.map((y) => (
              <li key={y.id} className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-bold">{t(`yieldOutput.${y.output}`)}</span>
                <span>
                  {decimal(y.quantity, locale)} {t(`yieldUnit.${y.unit}`)}
                </span>
                <span className="text-muted">
                  {y.areaHa ? `${decimal(Math.round((y.quantity / y.areaHa) * 100) / 100, locale)} ${t(`yieldUnit.${y.unit}`)}/ha · ` : ""}
                  {y.date ? fmt.day(y.date) : ""}
                  {y.moisturePct !== null ? ` · ${decimal(y.moisturePct, locale)}%` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          none(t("card.noYields"))
        )}
      </Block>

      {withPhotos && card.photos.length > 0 && (
        <Block title={t("card.photos")} icon={<Camera size={15} aria-hidden />}>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {card.photos.map((p) => (
              <li key={p.id}>
                <img src={orgApi.fileUrl(p.id, "thumb")} alt={p.caption ?? p.name} loading="lazy" className="aspect-[4/3] w-full rounded-control bg-surface-2 object-cover" />
                <span className="text-xs text-muted">{fmt.day(p.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <FileText size={13} aria-hidden />
        {t("card.noPrices")}
      </p>
    </Card>
  );
}
