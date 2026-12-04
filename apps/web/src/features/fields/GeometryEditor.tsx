import { Layers3 } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { bufferLine, excludedAreaHa, GeometryError, unionAreas, type AreaGeometry, type ExclusionKind, type LonLat } from "@sierra/shared";
import { Button, Card, Chip, EmptyState, Field, Group, Input, PageLoader, Segmented, tapHeightOptions, useConfirm } from "../../core/ui";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useAssets } from "../assets";
import { parseNumber } from "../fieldwork";
import { EditorFrame, EditorMap, Figure, previewGeometry, ProblemText, SaveBar, shapeFacts, ShapeButtons, ShapeHint, surroundings, useHa, type ToolProps } from "./EditorParts";
import type { MapShape } from "./LandMap";
import { useField, useFields } from "./queries";
import { newShape, replaceWith, toGeometry, toLine, type ShapeState } from "./shapeEditor";
import { MergeTool, SplitTool } from "./SplitMergeTools";

export type GeometryTool = "boundary" | "exclusion" | "split" | "merge";

/**
 * The screens that change a field's shapes: its outline, an area not treated, a cut, a merge. Loaded only when one is
 * opened, with the clipping library the cuts and buffers need.
 */
export default function GeometryEditor({ fieldId, tool }: { fieldId: string; tool: GeometryTool }) {
  const t = useT();
  const navigate = useNavigate();
  const { can } = useOrg();
  const assets = useAssets();
  const land = useField(fieldId);
  const fields = useFields();
  const asset = assets.data?.find((a) => a.id === fieldId && a.kind === "field");
  const others = useMemo(
    () => (assets.data ?? []).filter((a) => a.kind === "field" && a.id !== fieldId).flatMap((a) => fields.data?.filter((f) => f.assetId === a.id).map((f) => ({ asset: a, land: f })) ?? []),
    [assets.data, fields.data, fieldId],
  );
  if (!can("assets.manage")) return <EmptyState title={t("err.forbidden")} />;
  if (assets.isPending || land.isPending || fields.isPending) return <PageLoader />;
  if (!asset || !land.data) return <EmptyState title={t("err.not_found")} />;
  const props: ToolProps = { asset, land: land.data, others, done: (to) => navigate(to ?? `/assets/${fieldId}`, { replace: true }) };
  if (tool === "boundary") return <BoundaryTool {...props} />;
  if (tool === "exclusion") return <ExclusionTool {...props} />;
  if (tool === "split") return <SplitTool {...props} />;
  return <MergeTool {...props} />;
}

/** Draws the field's outline, or edits the one it has (the parcels' outline to start with). */
function BoundaryTool(props: ToolProps) {
  const { asset, land, done } = props;
  const t = useT();
  const ha = useHa();
  const orgApi = useOrgApi();
  const act = useAct();
  const [shape, setShape] = useState<ShapeState>(() => newShape("polygon", land.boundary));
  const [dragging, setDragging] = useState<LonLat[][][] | null>(null);
  const [busy, setBusy] = useState(false);
  const parcelsOutline = useMemo(() => {
    try {
      return unionAreas(land.parcels.map((p) => p.geometry));
    } catch {
      return null;
    }
  }, [land.parcels]);
  const geometry = previewGeometry(dragging) ?? toGeometry(shape);
  // While still drawing, the area it would have if closed now.
  const facts = shapeFacts(geometry ?? (shape.open ? previewGeometry(shape.parts) : null));
  const change = (s: ShapeState) => {
    setDragging(null);
    setShape(s);
  };
  const snapTo = useMemo(() => [...land.parcels.map((p) => p.geometry), ...props.others.flatMap((o) => (o.land.boundary ? [o.land.boundary] : []))], [land.parcels, props.others]);
  // The outline as it was, dashed under the one being edited, and what the map opens on.
  const shapes: MapShape[] = [...surroundings(props, { exclusions: false }), ...(land.boundary ? [{ id: asset.id, geometry: land.boundary, tone: "parcel" as const }] : [])];
  const fitIds = land.boundary ? [asset.id] : undefined;

  const save = async () => {
    const boundary = toGeometry(shape);
    if (!boundary) return;
    setBusy(true);
    const ok = await act(() => orgApi.put("/fields/:id/boundary", { id: asset.id }, { boundary }), t("geo.boundary.saved"));
    setBusy(false);
    if (ok) done();
  };

  return (
    <EditorFrame asset={asset} title={land.boundary ? t("geo.boundary.edit") : t("geo.boundary.draw")} map={<EditorMap shapes={shapes} fitKey={asset.id} fitIds={fitIds} editor={{ shape, snapTo, onChange: change, onPreview: setDragging }} />}>
      <Card className="grid gap-3 p-4">
        <div className="grid grid-cols-2 gap-3">
          <Figure label={t("geo.area")} value={ha(facts.areaHa)} note={shape.open ? t("geo.areaOpen") : t("geo.areaLive")} />
          {land.parcelsAreaHa !== null && <Figure label={t("fields.area.registered")} value={ha(land.parcelsAreaHa)} />}
        </div>
        <ShapeHint shape={shape} />
        <ShapeButtons
          shape={shape}
          onChange={change}
          extra={
            parcelsOutline && (
              <Button size="sm" className="max-lg:min-h-tap" icon={<Layers3 size={16} aria-hidden />} onClick={() => change(replaceWith(shape, parcelsOutline))}>
                {t("geo.fromParcels")}
              </Button>
            )
          }
        />
        <ProblemText problem={shape.open ? null : facts.problem} />
        <p className="text-sm text-muted">{land.parcelCount ? t("geo.boundary.manualNote") : t("geo.boundary.noParcelsNote")}</p>
      </Card>
      <SaveBar onSave={save} onCancel={() => done()} disabled={!geometry || !!facts.problem || shape.open} busy={busy} />
    </EditorFrame>
  );
}

const WIDTHS = [3, 5, 10, 20];

/** Marks an area of the field that is not treated: drawn as a shape, or a strip along a drawn line. */
function ExclusionTool(props: ToolProps) {
  const { asset, land, done } = props;
  const t = useT();
  const ha = useHa();
  const { locale } = useLocale();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const [params] = useSearchParams();
  const existing = land.exclusions.find((e) => e.id === params.get("id"));
  const [name, setName] = useState(existing?.name ?? "");
  const [kind, setKind] = useState<ExclusionKind>(existing?.kind ?? "buffer");
  const [width, setWidth] = useState(existing?.widthM ? String(existing.widthM).replace(".", locale === "pl" ? "," : ".") : "20");
  const [area, setArea] = useState(() => newShape("polygon", existing?.kind === "area" ? existing.geometry : null));
  const [line, setLine] = useState(() => newShape("line", null, existing?.line));
  const [dragging, setDragging] = useState<LonLat[][][] | null>(null);
  const [busy, setBusy] = useState(false);
  const shape = kind === "area" ? area : line;
  const setShape = kind === "area" ? setArea : setLine;
  const widthM = parseNumber(width);
  const others = land.exclusions.filter((e) => e.id !== existing?.id).map((e) => e.geometry);

  let geometry: AreaGeometry | null = null;
  let failed = false;
  if (kind === "area") geometry = previewGeometry(dragging) ?? toGeometry(area);
  else {
    const points = dragging?.[0]?.[0] ?? toLine(line);
    try {
      geometry = points.length && widthM && widthM >= 0.5 ? bufferLine(points, widthM) : null;
    } catch (err) {
      failed = err instanceof GeometryError;
    }
  }
  const facts = shapeFacts(geometry, "exclusion");
  const inside = geometry ? excludedAreaHa(land.boundary, [geometry]) : 0;
  const treatable = land.areaHa === null ? null : Math.max(0, land.areaHa - excludedAreaHa(land.boundary, geometry ? [...others, geometry] : others));
  const problem = facts.problem ?? (failed ? "geometry_failed" : geometry && inside <= 0 ? "exclusion_outside" : null);
  const change = (s: ShapeState) => {
    setDragging(null);
    setShape(s);
  };
  const shapes: MapShape[] = [
    ...surroundings(props, { exclusions: false }).filter((s) => s.tone !== "field"),
    ...(land.boundary ? [{ id: asset.id, geometry: land.boundary, tone: "field" as const, label: asset.name }] : []),
    ...land.exclusions.filter((e) => e.id !== existing?.id).map((e): MapShape => ({ id: e.id, geometry: e.geometry, tone: "exclusion", label: e.name })),
    ...(geometry ? [{ id: "draft", geometry, tone: "exclusion" as const }] : []),
  ];
  const snapTo = land.boundary ? [land.boundary, ...land.parcels.map((p) => p.geometry)] : [];

  const save = async () => {
    const body = kind === "area" ? { name, kind, geometry: toGeometry(area)! } : { name, kind, line: toLine(line), widthM };
    setBusy(true);
    const ok = existing
      ? await act(() => orgApi.put("/fields/:id/exclusions/:exclusionId", { id: asset.id, exclusionId: existing.id }, body), t("geo.exclusion.saved"))
      : await act(() => orgApi.post("/fields/:id/exclusions", { id: asset.id }, body), t("geo.exclusion.saved"));
    setBusy(false);
    if (ok) done();
  };
  const remove = async () => {
    if (!existing || !(await confirm({ title: t("geo.exclusion.removeTitle"), message: t("geo.exclusion.removeText", { name: existing.name }), confirmLabel: t("common.remove"), danger: true }))) return;
    if (await act(() => orgApi.del("/fields/:id/exclusions/:exclusionId", { id: asset.id, exclusionId: existing.id }))) done();
  };

  if (!land.boundary) return <EmptyState title={t("err.field_no_boundary")} />;
  return (
    <EditorFrame asset={asset} title={existing ? t("geo.exclusion.edit") : t("geo.exclusion.add")} map={<EditorMap shapes={shapes} fitKey={asset.id} fitIds={[asset.id]} editor={{ shape, snapTo, onChange: change, onPreview: setDragging }} />}>
      <Card className="grid gap-3 p-4">
        <Field label={t("geo.exclusion.name")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("geo.exclusion.namePlaceholder")} maxLength={80} />
        </Field>
        <Segmented
          label={t("geo.exclusion.kind")}
          value={kind}
          onChange={(k) => {
            setDragging(null);
            setKind(k);
          }}
          options={[
            { value: "buffer", label: t("geo.exclusion.kind.buffer") },
            { value: "area", label: t("geo.exclusion.kind.area") },
          ]}
          className={tapHeightOptions}
        />
        {kind === "buffer" && (
          <Group label={t("geo.exclusion.width")}>
            <div className="flex flex-wrap items-center gap-2">
              <Input inputMode="decimal" value={width} onChange={(e) => setWidth(e.target.value)} className="w-24" aria-label={t("geo.exclusion.width")} />
              {WIDTHS.map((w) => (
                <Chip key={w} active={widthM === w} onClick={() => setWidth(String(w))} className="max-lg:min-h-tap">
                  {w} m
                </Chip>
              ))}
            </div>
            <p className="mt-1.5 text-sm text-muted">{t("geo.exclusion.widthHint")}</p>
          </Group>
        )}
        <ShapeHint shape={shape} />
        <ShapeButtons shape={shape} onChange={change} />
        <div className="grid grid-cols-2 gap-3">
          <Figure label={t("geo.exclusion.inside")} value={ha(inside)} />
          <Figure label={t("geo.treatable")} value={ha(treatable)} note={t("geo.ofArea", { area: ha(land.areaHa) })} />
        </div>
        <ProblemText problem={problem} />
      </Card>
      <SaveBar
        onSave={save}
        onCancel={() => done()}
        disabled={!name.trim() || !geometry || !!problem || (kind === "area" && area.open)}
        busy={busy}
        danger={
          existing && (
            <Button variant="danger" onClick={remove}>
              {t("common.remove")}
            </Button>
          )
        }
      />
    </EditorFrame>
  );
}
