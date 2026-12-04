import { ClipboardList, Download, FileUp, Plus, Search, X } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { isOpenStatus, type AssetDto, type FieldDto } from "@sierra/shared";
import { FieldsIcon } from "../assets";
import { assetIcon, AssetKindTabs } from "../assets";
import { BoundaryShape, LandMap, type MapShape } from "./LandMap";
import { Badge, Button, buttonClass, cx, EmptyState, IconButton, Input, PageHeader, PageLoader, Segmented, tapHeightOptions } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { label, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useOrgApi } from "../../core/queries";
import { useAssets } from "../assets";
import { useCropColoring } from "../rotation";
import { useTickets } from "../tickets";
import { useFields } from "./queries";

const DESKTOP = "(min-width: 1024px)";
// The file writers load only when someone exports.
const ExportFieldsDialog = lazy(() => import("./ExportFieldsDialog").then((m) => ({ default: m.ExportFieldsDialog })));

function useIsDesktop() {
  const [matches, setMatches] = useState(() => window.matchMedia(DESKTOP).matches);
  useEffect(() => {
    const query = window.matchMedia(DESKTOP);
    const onChange = () => setMatches(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return matches;
}

/** Fields: list and map side by side on desktop, one at a time on a phone. */
export function FieldsPage() {
  const t = useT();
  const fmt = useFmt();
  const { can } = useOrg();
  const forms = useForms();
  const assets = useAssets();
  const fields = useFields();
  const tickets = useTickets();
  const desktop = useIsDesktop();
  const [view, setView] = useState<"list" | "map">("list");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const coloring = useCropColoring();

  const land = useMemo(() => new Map((fields.data ?? []).map((f) => [f.assetId, f])), [fields.data]);
  const all = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "field"), [assets.data]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? all.filter((a) => `${a.name} ${label(t, "assetType", a.type)} ${land.get(a.id)?.soilClasses.join(" ") ?? ""}`.toLowerCase().includes(needle)) : all;
  }, [all, land, q, t]);
  const colorOf = coloring.colorOf;
  const shapes = useMemo(
    () =>
      shown.flatMap((a): MapShape[] => {
        const boundary = land.get(a.id)?.boundary;
        return boundary ? [{ id: a.id, geometry: boundary, tone: "field", label: a.name, color: colorOf(a.id) }] : [];
      }),
    [shown, land, colorOf],
  );
  const openCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const x of tickets.data ?? []) if (isOpenStatus(x.status)) for (const id of x.assetIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  }, [tickets.data]);

  const total = all.reduce((sum, a) => sum + (land.get(a.id)?.areaHa ?? 0), 0);
  const picked = shown.find((a) => a.id === selected);
  const add = () => forms.open({ kind: "asset", assetKind: "field" });
  const showList = desktop || view === "list";
  const showMap = desktop || view === "map";
  const showMapControls = desktop;

  return (
    <>
      <PageHeader
        title={t("nav.fields")}
        subtitle={assets.data && fields.data ? [t("assets.countFields", { n: all.length }), total > 0 && t("fields.totalArea", { area: fmt.ha(total) })].filter(Boolean).join(" · ") : undefined}
        actions={
          <>
            {all.length > 0 && (
              <>
                <Button className="max-sm:hidden" icon={<Download size={18} aria-hidden />} onClick={() => setExporting(true)}>
                  {t("geo.export.button")}
                </Button>
                <IconButton label={t("geo.export.button")} className="border border-line bg-surface sm:hidden" onClick={() => setExporting(true)}>
                  <Download size={19} aria-hidden />
                </IconButton>
              </>
            )}
            {(all.length > 0 || can("assets.manage")) && (
              <Link to="/fields/arimr" className={buttonClass({ className: "max-sm:size-tap max-sm:px-0" })} aria-label={t("lpis.open")}>
                <FileUp size={18} aria-hidden />
                <span className="max-sm:hidden">{t("lpis.open")}</span>
              </Link>
            )}
            {can("assets.manage") && (
              <Button variant="primary" icon={<Plus size={19} strokeWidth={2.5} aria-hidden />} onClick={add}>
                {t("assets.newField")}
              </Button>
            )}
          </>
        }
      />
      {exporting && (
        <Suspense fallback={null}>
          <ExportFieldsDialog fields={all} land={land} onClose={() => setExporting(false)} />
        </Suspense>
      )}

      <div className="mb-4 grid grid-cols-1 gap-2.5">
        <AssetKindTabs kind="field" />
        {all.length > 0 && (
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1 sm:max-w-xs">
              <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("common.search")} aria-label={t("common.search")} className="pl-10" />
            </div>
            {showMapControls && <div className="max-lg:hidden">{coloring.control}</div>}
            <Segmented
              label={t("fields.view")}
              value={view}
              onChange={setView}
              options={[
                { value: "list", label: t("fields.view.list") },
                { value: "map", label: t("fields.view.map") },
              ]}
              className={`shrink-0 lg:hidden ${tapHeightOptions}`}
            />
          </div>
        )}
      </div>

      {assets.isPending || fields.isPending ? (
        <PageLoader />
      ) : !all.length ? (
        <EmptyState
          icon={<FieldsIcon size={24} aria-hidden />}
          title={t("assets.emptyFields")}
          text={t("assets.emptyFieldsText")}
          action={
            can("assets.manage") ? (
              <Button variant="primary" icon={<Plus size={18} aria-hidden />} onClick={add}>
                {t("assets.newField")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:items-start xl:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
          {showList &&
            (shown.length ? (
              <ul className="grid grid-cols-1 gap-2.5">
                {shown.map((a) => (
                  <li key={a.id} onMouseEnter={() => setSelected(a.id)}>
                    <FieldRow asset={a} land={land.get(a.id)} open={openCount.get(a.id) ?? 0} active={desktop && a.id === selected} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={t("common.nothingFound")} />
            ))}
          {showMap && (
            <div className="relative lg:sticky lg:top-8">
              <LandMap
                shapes={shapes}
                fitKey={shapes.map((s) => s.id).join()}
                selectedId={selected}
                onShapeClick={setSelected}
                onPick={() => setSelected(null)}
                interaction="full"
                className={cx("min-h-80", coloring.on ? "h-[calc(100dvh-24rem)] lg:h-[calc(100dvh-17rem)]" : "h-[calc(100dvh-20rem)] lg:h-[calc(100dvh-13rem)]")}
              />
              <div className="mt-2 grid gap-2 lg:hidden">{coloring.control}</div>
              {coloring.legend && <div className="mt-2">{coloring.legend}</div>}
              {picked && (
                <div className="absolute bottom-6 left-2 right-20 z-10 flex items-center gap-2 rounded-card border border-line bg-surface p-2.5 pl-3.5 shadow-pop lg:bottom-2 lg:right-auto lg:w-80">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.9375rem] font-bold">{picked.name}</span>
                    <span className="block truncate text-sm text-muted">{fieldSummary(t, fmt, picked, land.get(picked.id))}</span>
                  </span>
                  <Link to={`/assets/${picked.id}`} className="inline-flex min-h-tap shrink-0 items-center rounded-control bg-primary px-3.5 text-sm font-bold text-on-primary hover:bg-primary-hover">
                    {t("fields.open")}
                  </Link>
                  <IconButton label={t("common.close")} className="lg:hidden" onClick={() => setSelected(null)}>
                    <X size={18} aria-hidden />
                  </IconButton>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function fieldSummary(t: ReturnType<typeof useT>, fmt: ReturnType<typeof useFmt>, asset: AssetDto, land: FieldDto | undefined) {
  return [label(t, "assetType", asset.type), land?.areaHa ? fmt.ha(land.areaHa) : t("fields.noBoundary")].join(" · ");
}

function FieldRow({ asset, land, open, active }: { asset: AssetDto; land: FieldDto | undefined; open: number; active: boolean }) {
  const t = useT();
  const fmt = useFmt();
  const orgApi = useOrgApi();
  const Icon = assetIcon(asset);
  const classes = land?.soilClasses ?? [];
  return (
    <Link
      to={`/assets/${asset.id}`}
      className={cx("flex items-stretch gap-3 overflow-hidden rounded-card border bg-surface p-2.5 shadow-raise transition-[border-color,box-shadow] duration-150 hover:border-primary hover:shadow-pop", active ? "border-primary" : "border-line")}
    >
      <span className="flex size-[4.5rem] shrink-0 items-center justify-center overflow-hidden rounded-control bg-gradient-to-br from-primary-soft to-surface-2 text-primary-ink/50">
        {asset.coverFileId ? (
          <img src={orgApi.fileUrl(asset.coverFileId, "thumb")} alt="" loading="lazy" className="size-full object-cover" />
        ) : land?.boundary ? (
          <BoundaryShape geometry={land.boundary} className="size-full" />
        ) : (
          <Icon size={34} strokeWidth={1.25} aria-hidden />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-0.5">
        <span className="min-w-0">
          <span className="block truncate text-base font-bold">{asset.name}</span>
          <span className="block truncate text-sm text-muted">{fieldSummary(t, fmt, asset, land)}</span>
        </span>
        {(classes.length > 0 || open > 0 || (land?.areaBasis === "parcels" && !land.parcelsAreaOfficial)) && (
          <span className="flex flex-wrap items-center gap-1.5">
            {land?.areaBasis === "parcels" && !land.parcelsAreaOfficial && <Badge tone="warn">{t("fields.area.computed")}</Badge>}
            {classes.slice(0, 4).map((c) => (
              <Badge key={c} tone="muted">
                {c}
              </Badge>
            ))}
            {classes.length > 4 && <Badge tone="muted">+{classes.length - 4}</Badge>}
            {open > 0 && (
              <Badge tone="info" icon={<ClipboardList size={12} aria-hidden />}>
                {t("assets.openTickets", { n: open })}
              </Badge>
            )}
          </span>
        )}
      </span>
    </Link>
  );
}
