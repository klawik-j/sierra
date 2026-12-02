import { Loader2, RefreshCw, Search, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { PARCEL_TERYT_PATTERN, type FieldDetailDto, type ParcelLookupDto, type ParcelRefDto } from "@sierra/shared";
import { LandMap, type MapShape } from "./LandMap";
import { Badge, Button, Field, IconButton, Input, Modal, Segmented, tapHeight, tapHeightOptions } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT, type TFn } from "../../core/i18n";
import { errorText, useAct, useOrgApi } from "../../core/queries";
import { useFields } from "./queries";

/** "gm. Gniezno · powiat gnieźnieński · wielkopolskie" — what tells two precincts of the same name apart. */
export const parcelPlace = (t: TFn, p: Pick<ParcelRefDto, "commune" | "county" | "voivodeship">) => [p.commune && t("fields.commune", { name: p.commune }), p.county, p.voivodeship].filter(Boolean).join(" · ");

/**
 * Adds cadastral parcels to a field from Geoportal: by precinct name and parcel number, or by tapping the parcel on the map.
 * The dialog stays open after adding, because a field often lies on several parcels.
 */
export function AddParcelDialog({ fieldId, land, onClose }: { fieldId: string; land: FieldDetailDto; onClose: () => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const fields = useFields();
  const [mode, setMode] = useState<"number" | "map">("number");
  const [precinct, setPrecinct] = useState(() => land.parcels[0]?.precinct ?? "");
  const [number, setNumber] = useState("");
  const [candidates, setCandidates] = useState<ParcelRefDto[] | null>(null);
  const [preview, setPreview] = useState<ParcelLookupDto | null>(null);
  const [busy, setBusy] = useState<"search" | "lookup" | "add" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the answer to the latest question may be shown: taps on the map can overtake each other.
  const latest = useRef(0);

  const ask = async <T,>(kind: "search" | "lookup", request: () => Promise<T>): Promise<T | undefined> => {
    const mine = ++latest.current;
    setBusy(kind);
    setError(null);
    setPreview(null);
    try {
      const result = await request();
      return mine === latest.current ? result : undefined;
    } catch (err) {
      if (mine === latest.current) setError(errorText(t, err));
      return undefined;
    } finally {
      if (mine === latest.current) setBusy(null);
    }
  };

  const show = async (teryt: string) => {
    const found = await ask("lookup", () => orgApi.get("/geoportal/parcel", { teryt }));
    if (found) setPreview(found);
  };

  const search = async () => {
    if (!number.trim()) return;
    setCandidates(null);
    if (!precinct.trim() && !PARCEL_TERYT_PATTERN.test(number.trim())) {
      latest.current++;
      setPreview(null);
      setError(t("fields.add.needPrecinct"));
      return;
    }
    const found = await ask("search", () => orgApi.get("/geoportal/parcels", { number: number.trim(), precinct: precinct.trim() || undefined }));
    if (!found) return;
    setCandidates(found);
    if (found.length === 1) await show(found[0]!.teryt);
  };

  const pick = async (point: { lon: number; lat: number }) => {
    const found = await ask("lookup", () => orgApi.get("/geoportal/parcel-at", { lon: point.lon.toFixed(7), lat: point.lat.toFixed(7) }));
    if (found) setPreview(found);
  };

  const add = async () => {
    if (!preview) return;
    setBusy("add");
    const done = await act(() => orgApi.post("/fields/:id/parcels", { id: fieldId }, { teryt: preview.teryt }), t("fields.add.added", { number: preview.number }));
    setBusy(null);
    if (!done) return;
    setPreview(null);
    setCandidates(null);
    setNumber("");
  };

  /** Forgets the last answer, and any answer still on its way. */
  const dismiss = () => {
    latest.current++;
    setPreview(null);
    setError(null);
    setBusy(null);
  };

  // Switching the way of adding starts over. In the same render, so the map never opens with an old preview on it.
  const switchMode = (next: "number" | "map") => {
    dismiss();
    setMode(next);
  };

  const shapes = useMemo(() => {
    const out: MapShape[] = [];
    // The farm's other fields show where "home" is when this one has no land yet.
    for (const f of fields.data ?? []) if (f.boundary && f.assetId !== fieldId) out.push({ id: f.assetId, geometry: f.boundary, tone: "field" });
    for (const p of land.parcels) out.push({ id: p.id, geometry: p.geometry, tone: "parcel", label: p.number });
    if (land.boundary) out.push({ id: fieldId, geometry: land.boundary, tone: "field" });
    if (preview) out.push({ id: "preview", geometry: preview.geometry, tone: "preview", label: preview.number });
    return out;
  }, [fields.data, land, fieldId, preview]);

  // The map opens on this field's parcels as they are now (some may have been added since the dialog opened);
  // without any, on the rest of the farm.
  const openOn = land.parcels.length ? land.parcels.map((p) => p.id) : undefined;
  // Next to the search result only this field matters: a parcel that turns out to be far from the others is the wrong one.
  const nearby = useMemo(() => shapes.filter((s) => s.tone !== "field" || s.id === fieldId), [shapes, fieldId]);
  const already = !!preview && land.parcels.some((p) => p.teryt === preview.teryt);
  const working = busy === "search" || busy === "lookup";

  /** What the last search or tap came back with. */
  const result =
    busy === "lookup" ? (
      <p role="status" className="flex items-center gap-2 rounded-card border border-line bg-surface-2 px-3.5 py-2.5 text-sm text-muted">
        <Loader2 size={17} className="animate-spin" aria-hidden />
        {t("common.loading")}
      </p>
    ) : error ? (
      <p role="alert" className="rounded-card bg-danger-soft px-3.5 py-2.5 text-sm font-semibold text-danger">
        {error}
      </p>
    ) : preview ? (
      <div className="grid grid-cols-1 gap-3 rounded-card border border-line bg-surface-2 p-3.5">
        <ParcelFacts parcel={preview} />
        {preview.registry === "unavailable" && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <p className="min-w-0 flex-1">{t("fields.add.registryUnavailable")}</p>
            <Button size="sm" className={tapHeight} icon={<RefreshCw size={15} aria-hidden />} onClick={() => show(preview.teryt)}>
              {t("common.retry")}
            </Button>
          </div>
        )}
        {preview.registry === "no_data" && <p className="text-sm text-muted">{t("fields.area.computedHint")}</p>}
        {already && <p className="text-sm font-semibold text-warn">{t("fields.add.already")}</p>}
        {mode === "number" && <LandMap shapes={nearby} fitKey={preview.teryt} className="h-52" />}
      </div>
    ) : null;

  return (
    <Modal
      open
      onClose={onClose}
      title={t("fields.add.title")}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.done")}
          </Button>
          <Button variant="primary" onClick={add} disabled={!preview || already || working} busy={busy === "add"}>
            {t("fields.add.confirm")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <Segmented
          label={t("fields.add.title")}
          value={mode}
          onChange={switchMode}
          options={[
            { value: "number", label: t("fields.add.byNumber") },
            { value: "map", label: t("fields.add.byMap") },
          ]}
          className={`flex ${tapHeightOptions}`}
        />

        {mode === "number" ? (
          <form
            className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] sm:items-start"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void search();
            }}
          >
            <Field label={t("fields.add.precinct")} hint={t("fields.add.precinctHint")}>
              <Input value={precinct} onChange={(e) => setPrecinct(e.target.value)} placeholder={t("fields.add.precinctPlaceholder")} maxLength={80} autoCapitalize="words" autoCorrect="off" />
            </Field>
            <Field label={t("fields.add.number")} hint={t("fields.add.numberHint")}>
              <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="64/2" maxLength={60} inputMode="text" autoCapitalize="off" autoCorrect="off" />
            </Field>
            <Button type="submit" icon={<Search size={17} aria-hidden />} busy={busy === "search"} disabled={!number.trim()} className="sm:mt-[1.625rem]">
              {t("fields.add.search")}
            </Button>
          </form>
        ) : (
          <div className="grid grid-cols-1 gap-2">
            <p className="text-sm text-muted">{t("fields.add.mapHint")}</p>
            <div className="relative">
              <LandMap shapes={shapes} fitKey="open" fitIds={openOn} onPick={pick} zoomHint={!preview && !busy} interaction="full" className="h-[46dvh] min-h-64" />
              {/*
                On a phone over the map, so the answer to a tap is seen without scrolling, and closable, so it does not hide
                the parcels below it. On larger screens under the map, out of the way.
              */}
              {result && (
                <div className="absolute inset-x-2 bottom-6 z-10 max-h-[60%] overflow-y-auto overscroll-contain rounded-card shadow-pop [&>*:first-child]:min-h-12 [&>*:first-child]:pr-12 sm:relative sm:inset-auto sm:mt-2 sm:max-h-none sm:shadow-none">
                  {result}
                  <IconButton label={t("common.close")} className="absolute right-0.5 top-0.5" onClick={dismiss}>
                    <X size={18} aria-hidden />
                  </IconButton>
                </div>
              )}
            </div>
          </div>
        )}

        {mode === "number" && candidates && candidates.length > 1 && (
          <div>
            <p className="mb-1.5 text-sm font-semibold">{t("fields.add.candidates", { n: candidates.length })}</p>
            <ul className="max-h-56 divide-y divide-line overflow-y-auto overscroll-contain rounded-card border border-line">
              {candidates.map((c) => (
                <li key={c.teryt}>
                  <button type="button" onClick={() => show(c.teryt)} aria-pressed={preview?.teryt === c.teryt} className="flex min-h-12 w-full flex-col justify-center px-3.5 py-1.5 text-left hover:bg-surface-2 aria-pressed:bg-primary-soft">
                    <span className="text-[0.9375rem] font-semibold">{[c.number, c.precinct].filter(Boolean).join(" · ")}</span>
                    <span className="text-sm text-muted">{parcelPlace(t, c)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {mode === "number" && candidates?.length === 0 && !error && <p className="rounded-control bg-surface-2 px-3.5 py-2.5 text-sm">{t("fields.add.none")}</p>}

        {mode === "number" && result}
      </div>
    </Modal>
  );
}

/** Number, place, area with its source, and soil classes of a parcel. */
export function ParcelFacts({ parcel }: { parcel: Pick<ParcelLookupDto, "teryt" | "number" | "precinct" | "commune" | "county" | "voivodeship" | "areaHa" | "areaSource" | "soilClasses"> }) {
  const t = useT();
  const fmt = useFmt();
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <p className="text-[0.9375rem] font-bold">{[t("fields.parcel.title", { number: parcel.number }), parcel.precinct].filter(Boolean).join(" · ")}</p>
        <p className="ml-auto whitespace-nowrap text-[0.9375rem] font-bold tabular-nums">{fmt.ha(parcel.areaHa)}</p>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm text-muted">
        <p className="min-w-0">{parcelPlace(t, parcel)}</p>
        <p className={parcel.areaSource === "registry" ? "ml-auto" : "ml-auto font-semibold text-warn"}>{t(parcel.areaSource === "registry" ? "fields.area.official" : "fields.area.computed")}</p>
      </div>
      <p className="mt-0.5 break-all font-mono text-xs text-muted">{parcel.teryt}</p>
      {parcel.soilClasses.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {parcel.soilClasses.map((c) => (
            <Badge key={c} tone="primary">
              {c}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
