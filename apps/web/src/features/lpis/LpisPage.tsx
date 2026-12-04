import { ArrowLeft, FileUp, Info, Trash2 } from "lucide-react";
import { lazy, Suspense, useMemo, useRef, useState, type DragEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { fieldAreaIn, type LpisParcelDto, type LpisPreviewDto } from "@sierra/shared";
import { Button, Card, cx, EmptyState, Field, IconButton, PageHeader, PageLoader, Select, Spinner, tapHeight, useConfirm } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useAssets } from "../assets";
import { LandMap, useFields, type MapShape } from "../fields";
import { cropName, useCrops } from "../fieldwork";
import { AreaFigures, LpisLetter, pctText, signedHa } from "./parts";
import { areaDifference, cropMismatch, declaredOn, mainCrops } from "./plan";
import { useLpisImports, useLpisParcels } from "./queries";

const ImportPreview = lazy(() => import("./ImportPreview").then((m) => ({ default: m.ImportPreview })));

/** The application years to offer: the last few calendar years, next year, and every year with an import. */
function yearChoices(imported: number[]) {
  const now = new Date().getFullYear();
  return [...new Set([now + 1, now, now - 1, now - 2, now - 3, ...imported])].sort((a, b) => b - a);
}

/** `/fields/arimr`: the season's area-aid application, its agricultural parcels on the farm's fields, and the import. */
export function LpisPage() {
  const t = useT();
  const fmt = useFmt();
  const { can } = useOrg();
  const manage = can("assets.manage");
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const imports = useLpisImports();
  const importedYears = (imports.data ?? []).map((i) => i.season);
  const season = Number(params.get("season")) || importedYears[0] || new Date().getFullYear();
  const current = imports.data?.find((i) => i.season === season) ?? null;
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<LpisPreviewDto | null>(null);
  const [reading, setReading] = useState(false);

  const read = async (f: File) => {
    setReading(true);
    const form = new FormData();
    form.append("season", String(season));
    form.append("file", f);
    const got = await act(() => orgApi.postForm("/lpis/preview", form));
    setReading(false);
    if (got) {
      setFile(f);
      setPreview(got);
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: t("lpis.remove.title", { year: season }), message: t("lpis.remove.text"), confirmLabel: t("common.remove"), danger: true }))) return;
    await act(() => orgApi.del("/lpis/imports/:season", { season: String(season) }), t("lpis.remove.done"));
  };

  if (preview && file) {
    return (
      <Suspense fallback={<PageLoader />}>
        <ImportPreview
          preview={preview}
          file={file}
          onClose={() => {
            setPreview(null);
            setFile(null);
          }}
        />
      </Suspense>
    );
  }

  return (
    <>
      <Link to="/fields" className="-ml-1 mb-3 inline-flex min-h-tap items-center gap-1.5 rounded-control px-1 text-sm font-bold text-muted hover:text-fg lg:min-h-9">
        <ArrowLeft size={17} aria-hidden />
        {t("nav.fields")}
      </Link>
      <PageHeader title={t("lpis.title")} subtitle={t("lpis.subtitle")} />
      <div className="mb-4 grid grid-cols-1 gap-1.5 sm:max-w-md">
        <Field label={t("lpis.season")} hint={t("lpis.seasonHint", { year: season, prev: season - 1 })}>
          <Select value={season} onChange={(e) => setParams({ season: e.target.value }, { replace: true })}>
            {yearChoices(importedYears).map((y) => (
              <option key={y} value={y}>
                {t("lpis.seasonOption", { year: y })}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {imports.isPending ? (
        <PageLoader />
      ) : current ? (
        <div className="grid grid-cols-1 gap-4">
          <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold">{current.fileName}</p>
              <p className="text-sm text-muted">
                {[current.importedByName ? t("lpis.importedBy", { date: fmt.dateTime(current.importedAt), name: current.importedByName }) : t("lpis.importedAt", { date: fmt.dateTime(current.importedAt) }), t("lpis.parcelCount", { n: current.parcelCount }), current.farmNumber && t("lpis.farmNumber", { number: current.farmNumber })].filter(Boolean).join(" · ")}
              </p>
              {current.skipped.length > 0 && <p className="text-sm text-muted">{t("lpis.skippedList", { list: current.skipped.join(", ") })}</p>}
            </div>
            {manage && (
              <div className="flex flex-wrap gap-2">
                <FilePick label={t("lpis.reimportButton")} busy={reading} onFile={read} />
                <Button size="sm" variant="danger" className={tapHeight} icon={<Trash2 size={16} aria-hidden />} onClick={remove}>
                  {t("lpis.remove.button")}
                </Button>
              </div>
            )}
          </Card>
          <SeasonParcels season={season} manage={manage} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {manage ? <DropZone title={t("lpis.empty.title", { year: season })} text={t("lpis.empty.text")} busy={reading} onFile={read} /> : <EmptyState icon={<FileUp size={24} aria-hidden />} title={t("lpis.empty.title", { year: season })} text={t("lpis.empty.view")} />}
          <HowTo />
        </div>
      )}
    </>
  );
}

function HowTo() {
  const t = useT();
  return (
    <Card className="flex gap-3 p-4">
      <Info size={20} className="mt-0.5 shrink-0 text-info" aria-hidden />
      <div>
        <p className="font-bold">{t("lpis.howTo.title")}</p>
        <p className="text-sm text-muted">{t("lpis.howTo.text")}</p>
      </div>
    </Card>
  );
}

const ACCEPT = ".gml,.xml,.zip,application/gml+xml,application/xml,text/xml,application/zip";

/** A button that opens the file picker. */
function FilePick({ label, busy, onFile, primary }: { label: string; busy: boolean; onFile: (f: File) => void; primary?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onFile(f);
        }}
      />
      <Button size={primary ? "md" : "sm"} variant={primary ? "primary" : "secondary"} className={tapHeight} busy={busy} icon={<FileUp size={17} aria-hidden />} onClick={() => input.current?.click()}>
        {label}
      </Button>
    </>
  );
}

/** Where a file is chosen or dropped (a desktop drops it, a phone picks it). */
function DropZone({ title, text, busy, onFile }: { title: string; text: string; busy: boolean; onFile: (f: File) => void }) {
  const t = useT();
  const [over, setOver] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) onFile(f);
  };
  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cx("grid justify-items-center gap-2 rounded-card border-2 border-dashed px-5 py-8 text-center transition-colors", over ? "border-primary bg-primary-soft" : "border-line bg-surface")}
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary-ink">
        <FileUp size={24} aria-hidden />
      </span>
      <p className="font-bold">{title}</p>
      <p className="mb-2 max-w-md text-sm text-muted">{text}</p>
      {busy ? (
        <p className="flex items-center gap-2 font-semibold">
          <Spinner className="size-5" />
          {t("lpis.upload.reading")}
        </p>
      ) : (
        <>
          <FilePick label={t("lpis.upload.choose")} busy={busy} onFile={onFile} primary />
          <p className="text-sm text-muted max-lg:hidden">{t("lpis.upload.drop")}</p>
        </>
      )}
      <p className="text-xs text-muted">{t("lpis.upload.note")}</p>
    </div>
  );
}

/** The season's agricultural parcels by field: declared against Sierra's area and crop, on a map. */
function SeasonParcels({ season, manage }: { season: number; manage: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const fmt = useFmt();
  const parcels = useLpisParcels({ season });
  const assets = useAssets();
  const fields = useFields();
  const crops = useCrops({ season });
  const [selected, setSelected] = useState<string | null>(null);
  const land = useMemo(() => new Map((fields.data ?? []).map((f) => [f.assetId, f])), [fields.data]);
  const names = useMemo(() => new Map((assets.data ?? []).map((a) => [a.id, a.name])), [assets.data]);
  const main = useMemo(() => mainCrops(crops.data ?? [], season), [crops.data, season]);
  const list = useMemo(() => parcels.data ?? [], [parcels.data]);
  const fieldIds = [...new Set(list.map((p) => p.fieldId))].sort((a, b) => (names.get(a) ?? "").localeCompare(names.get(b) ?? "", "pl"));
  const shapes = useMemo(() => {
    const out: MapShape[] = [];
    for (const id of new Set(list.map((p) => p.fieldId))) {
      const boundary = land.get(id)?.boundary;
      if (boundary) out.push({ id: `field:${id}`, geometry: boundary, tone: "field", label: names.get(id) });
    }
    for (const p of list) if (p.geometry) out.push({ id: p.id, geometry: p.geometry, tone: "lpis", label: p.designation });
    return out;
  }, [list, land, names]);
  if (parcels.isPending || fields.isPending || assets.isPending) return <PageLoader />;

  let declaredTotal = 0;
  let sierraTotal = 0;
  const cards = fieldIds.map((id) => {
    const decl = declaredOn(list, id, season)!;
    const f = land.get(id);
    const sierra = f ? fieldAreaIn(f, season) : null;
    declaredTotal += decl.declaredHa ?? 0;
    sierraTotal += sierra ?? 0;
    return { id, decl, sierra };
  });

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
      <div className="grid min-w-0 grid-cols-1 gap-3">
        <AreaFigures
          items={[
            { title: t("lpis.col.declared"), value: fmt.ha(declaredTotal) },
            { title: t("lpis.col.sierraArea"), value: fmt.ha(sierraTotal) },
            { title: t("lpis.col.difference"), value: signedHa(fmt, Math.round((sierraTotal - declaredTotal) * 1e4) / 1e4) },
          ]}
        />
        <ul className="grid grid-cols-1 gap-3">
          {cards.map(({ id, decl, sierra }) => {
            const diff = areaDifference(decl.declaredHa, sierra);
            const sierraCrops = main.get(id);
            const mismatch = decl.crops.find((c) => cropMismatch(c, sierraCrops));
            return (
              <li key={id}>
                <Card className="p-4" onMouseEnter={() => setSelected(decl.parcels[0]?.id ?? null)}>
                  <Link to={`/assets/${id}`} className="font-bold hover:underline">
                    {names.get(id) ?? "—"}
                  </Link>
                  <ul className="mt-2 grid grid-cols-1 gap-2">
                    {decl.parcels.map((p) => (
                      <ParcelLine key={p.id} parcel={p} manage={manage} />
                    ))}
                  </ul>
                  <p className="mt-2 text-sm text-muted">
                    {[t("lpis.declared", { area: decl.declaredHa !== null ? fmt.ha(decl.declaredHa) : "—" }), `${t("lpis.col.sierraArea")}: ${sierra !== null ? fmt.ha(sierra) : "—"}`, diff && `${t("lpis.col.difference")}: ${diff.diffHa === 0 ? t("lpis.sameArea") : `${signedHa(fmt, diff.diffHa)} (${pctText(diff.share, locale)})`}`].filter(Boolean).join(" · ")}
                  </p>
                  {mismatch && sierraCrops && <p className="mt-1 text-sm font-semibold text-warn">{t("lpis.cropMismatch", { crop: sierraCrops.map((c) => cropName(t, { crop: c, name: null })).join(", ") })}</p>}
                  {!sierraCrops?.length && <p className="mt-1 text-sm text-muted">{t("lpis.noFieldCrop", { year: season })}</p>}
                </Card>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="min-w-0 lg:sticky lg:top-8">
        <LandMap shapes={shapes} fitKey={`${season}:${list.length}`} fitIds={list.map((p) => p.id)} selectedId={selected} onShapeClick={setSelected} interaction="page" className="h-80 sm:h-96 lg:h-[calc(100dvh-14rem)]" />
      </div>
    </div>
  );
}

/** One declared parcel: its letter, crop and area; managers move it to another field or remove it. */
function ParcelLine({ parcel: p, manage }: { parcel: LpisParcelDto; manage: boolean }) {
  const t = useT();
  const fmt = useFmt();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const assets = useAssets();
  const fields = (assets.data ?? []).filter((a) => a.kind === "field");
  const remove = async () => {
    if (!(await confirm({ title: t("lpis.removeParcel", { designation: p.designation }), message: t("lpis.removeParcel.text", { designation: p.designation }), confirmLabel: t("common.remove"), danger: true }))) return;
    await act(() => orgApi.del("/lpis/parcels/:id", { id: p.id }));
  };
  return (
    <li className="grid grid-cols-1 gap-2">
      <div className="flex items-center gap-2.5">
        <LpisLetter designation={p.designation} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{p.cropName ?? t("lpis.noCrop")}</span>
          <span className="block truncate text-sm text-muted">{[p.declaredAreaHa !== null && fmt.ha(p.declaredAreaHa), p.cropCode && t("lpis.code", { code: p.cropCode }), p.payments.length > 0 && t("lpis.payments", { list: p.payments.join(", ") })].filter(Boolean).join(" · ")}</span>
        </span>
        {manage && (
          <IconButton label={t("lpis.removeParcel", { designation: p.designation })} onClick={remove}>
            <Trash2 size={16} aria-hidden />
          </IconButton>
        )}
      </div>
      {manage && (
        <div className="min-w-0 pl-11">
          <Select aria-label={t("lpis.moveParcel")} value={p.fieldId} onChange={(e) => act(() => orgApi.patch("/lpis/parcels/:id", { id: p.id }, { fieldId: e.target.value }), t("lpis.moved"))}>
            {fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </div>
      )}
    </li>
  );
}
