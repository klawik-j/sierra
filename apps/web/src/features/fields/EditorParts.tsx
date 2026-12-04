import { ArrowLeft, Check, Eraser, Trash2, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { areaHa, geometryProblem, type AreaGeometry, type AssetDto, type FieldDetailDto, type FieldDto, type LonLat } from "@sierra/shared";
import { LandMap, type MapEditor, type MapShape } from "./LandMap";
import { Button, Card, cx, PageHeader } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { canClose, canRemove, canUndo, clear, close, cornerCount, removeCorner, undo, type ShapeState } from "./shapeEditor";

/** What every geometry tool works with: the field, its land, and the farm's other fields around it. */
export interface ToolProps {
  asset: AssetDto;
  land: FieldDetailDto;
  others: { asset: AssetDto; land: FieldDto }[];
  done: (to?: string) => void;
}

/** The page of a tool: the map large, the controls beside it on a desktop and under it on a phone. */
export function EditorFrame({ asset, title, map, children }: { asset: AssetDto; title: string; map: ReactNode; children: ReactNode }) {
  return (
    <>
      <Link to={`/assets/${asset.id}`} className="-ml-1 mb-3 inline-flex min-h-tap items-center gap-1.5 rounded-control px-1 text-sm font-bold text-muted hover:text-fg lg:min-h-9">
        <ArrowLeft size={17} aria-hidden />
        {asset.name}
      </Link>
      <PageHeader title={title} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="lg:sticky lg:top-8">{map}</div>
        <div className="grid gap-3">{children}</div>
      </div>
    </>
  );
}

/** The map of a tool, as tall as a phone allows while leaving the controls in reach. */
export function EditorMap({ shapes, editor, fitKey, fitIds, onShapeClick, selectedId }: { shapes: MapShape[]; editor?: MapEditor; fitKey: string; fitIds?: string[]; onShapeClick?: (id: string) => void; selectedId?: string | null }) {
  return <LandMap shapes={shapes} editor={editor} fitKey={fitKey} fitIds={fitIds} onShapeClick={onShapeClick} selectedId={selectedId} interaction="full" className="h-[58dvh] min-h-72 lg:h-[calc(100dvh-12rem)]" />;
}

/** Undo, remove the chosen corner, close the outline, start over: the same row in every tool. */
export function ShapeButtons({ shape, onChange, extra }: { shape: ShapeState; onChange: (s: ShapeState) => void; extra?: ReactNode }) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" className="max-lg:min-h-tap" icon={<Undo2 size={16} aria-hidden />} disabled={!canUndo(shape)} onClick={() => onChange(undo(shape))}>
        {t("geo.undo")}
      </Button>
      {canClose(shape) && (
        <Button size="sm" variant="soft" className="max-lg:min-h-tap" icon={<Check size={16} aria-hidden />} onClick={() => onChange(close(shape))}>
          {t("geo.close")}
        </Button>
      )}
      <Button size="sm" className="max-lg:min-h-tap" icon={<Trash2 size={16} aria-hidden />} disabled={!canRemove(shape)} onClick={() => onChange(removeCorner(shape))}>
        {t("geo.removeCorner")}
      </Button>
      <Button size="sm" className="max-lg:min-h-tap" icon={<Eraser size={16} aria-hidden />} disabled={!cornerCount(shape)} onClick={() => onChange(clear(shape))}>
        {t("geo.startOver")}
      </Button>
      {extra}
    </div>
  );
}

/** What to do next with the shape, in a line. */
export function ShapeHint({ shape }: { shape: ShapeState }) {
  const t = useT();
  const text =
    shape.kind === "line"
      ? cornerCount(shape)
        ? t("geo.hint.lineEdit")
        : t("geo.hint.line")
      : shape.open
        ? canClose(shape)
          ? t("geo.hint.close")
          : t("geo.hint.draw")
        : t("geo.hint.edit");
  return <p className="text-sm text-muted">{text}</p>;
}

/** A big figure with its label, for the live area. */
export function Figure({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "warn" | "danger" }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-0.5 text-2xl font-extrabold tabular-nums tracking-tight">{value}</p>
      {note && <p className={cx("text-sm", tone === "danger" ? "font-semibold text-danger" : tone === "warn" ? "font-semibold text-warn" : "text-muted")}>{note}</p>}
    </div>
  );
}

/** The outline of a shape drawn so far and what would stop it from being saved. */
export function shapeFacts(geometry: AreaGeometry | null, kind: "field" | "exclusion" = "field") {
  if (!geometry) return { areaHa: null, problem: null };
  return { areaHa: areaHa(geometry), problem: geometryProblem(geometry, kind) };
}

/** The live area while a corner is dragged, else the shape's. */
export function previewGeometry(parts: LonLat[][][] | null): AreaGeometry | null {
  if (!parts) return null;
  const polygons = parts.map((rings) => rings.filter((r) => r.length >= 3).map((r) => [...r, r[0]!])).filter((r) => r.length);
  if (!polygons.length) return null;
  return polygons.length === 1 ? { type: "Polygon", coordinates: polygons[0]! } : { type: "MultiPolygon", coordinates: polygons };
}

/** Shapes the field is drawn among: other fields named, its parcels dashed, its excluded areas. */
export function surroundings(props: Pick<ToolProps, "land" | "others">, { parcels = true, exclusions = true }: { parcels?: boolean; exclusions?: boolean } = {}): MapShape[] {
  const out: MapShape[] = props.others.flatMap((o) => (o.land.boundary ? [{ id: o.asset.id, geometry: o.land.boundary, tone: "field" as const, label: o.asset.name }] : []));
  if (parcels) out.push(...props.land.parcels.map((p): MapShape => ({ id: `parcel-${p.id}`, geometry: p.geometry, tone: "parcel" })));
  if (exclusions) out.push(...props.land.exclusions.map((e): MapShape => ({ id: `exclusion-${e.id}`, geometry: e.geometry, tone: "exclusion", label: e.name })));
  return out;
}

export function ProblemText({ problem }: { problem: string | null }) {
  const t = useT();
  if (!problem) return null;
  return (
    <p role="alert" className="rounded-card bg-danger-soft p-3 text-sm font-semibold text-danger">
      {t(`err.${problem}` as "err.boundary_self_intersects")}
    </p>
  );
}

export function SaveBar({ onSave, onCancel, disabled, busy, label, danger }: { onSave: () => void; onCancel: () => void; disabled?: boolean; busy?: boolean; label?: string; danger?: ReactNode }) {
  const t = useT();
  return (
    <Card className="flex flex-wrap items-center justify-end gap-2 p-3">
      {danger && <span className="mr-auto">{danger}</span>}
      <Button onClick={onCancel}>{t("common.cancel")}</Button>
      <Button variant="primary" onClick={onSave} disabled={disabled} busy={busy}>
        {label ?? t("common.save")}
      </Button>
    </Card>
  );
}

/** The figure of an area, or a dash. */
export function useHa() {
  const fmt = useFmt();
  return (n: number | null | undefined) => (n === null || n === undefined ? "—" : fmt.ha(Math.round(n * 1e4) / 1e4));
}
