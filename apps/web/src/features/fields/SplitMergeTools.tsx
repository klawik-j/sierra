import { AlertTriangle, Check } from "lucide-react";
import { useMemo, useState } from "react";
import { areaHa, areasConnected, areasTouch, GeometryError, splitArea, unionAreas, type AreaGeometry, type LonLat } from "@sierra/shared";
import { Card, cx, Field, Input, useConfirm } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { EditorFrame, EditorMap, Figure, ProblemText, SaveBar, ShapeButtons, ShapeHint, surroundings, useHa, type ToolProps } from "./EditorParts";
import type { MapShape } from "./LandMap";
import { newShape, toLine, type ShapeState } from "./shapeEditor";

/** Colours of the pieces of a cut, told apart on the aerial photo and the street map. */
const PIECE_COLORS = ["#22c55e", "#f59e0b", "#a855f7", "#ec4899", "#14b8a6", "#ef4444"];
const letter = (i: number) => String.fromCharCode(65 + i);

/** Cuts the field along a line drawn across it; names the pieces and says which one stays this field. */
export function SplitTool(props: ToolProps) {
  const { asset, land, done } = props;
  const t = useT();
  const ha = useHa();
  const orgApi = useOrgApi();
  const act = useAct();
  const [shape, setShape] = useState<ShapeState>(() => newShape("line"));
  const [dragging, setDragging] = useState<LonLat[] | null>(null);
  // Names and the piece that stays belong to a cut: a line redrawn into another number of pieces starts them afresh.
  const [choice, setChoice] = useState<{ count: number; names: Record<number, string>; keep: number }>({ count: 0, names: {}, keep: 0 });
  const [busy, setBusy] = useState(false);
  const line = dragging ?? toLine(shape);

  const { pieces, problem } = useMemo((): { pieces: AreaGeometry[]; problem: string | null } => {
    if (!land.boundary || line.length < 2) return { pieces: [], problem: null };
    try {
      return { pieces: splitArea(land.boundary, line), problem: null };
    } catch (err) {
      return { pieces: [], problem: err instanceof GeometryError ? err.code : "geometry_failed" };
    }
  }, [land.boundary, line]);
  if (choice.count !== pieces.length) setChoice({ count: pieces.length, names: {}, keep: 0 });
  const { names, keep } = choice;
  const setKeep = (i: number) => setChoice({ ...choice, keep: i });
  const setNames = (next: Record<number, string>) => setChoice({ ...choice, names: next });
  const nameOf = (i: number) => names[i] ?? (i === keep ? asset.name : `${asset.name} ${letter(i)}`);
  const shapes: MapShape[] = [
    ...surroundings(props, { exclusions: false }),
    ...(pieces.length
      ? pieces.map((g, i): MapShape => ({ id: `piece-${i}`, geometry: g, tone: "field", color: PIECE_COLORS[i % PIECE_COLORS.length], label: `${letter(i)} · ${ha(areaHa(g))}` }))
      : land.boundary
        ? [{ id: asset.id, geometry: land.boundary, tone: "field" as const, label: asset.name }]
        : []),
  ];

  const save = async () => {
    setBusy(true);
    const res = await act(() => orgApi.post("/fields/:id/split", { id: asset.id }, { line: toLine(shape), names: pieces.map((_, i) => nameOf(i).trim()), keep }), t("geo.split.saved", { n: pieces.length }));
    setBusy(false);
    if (res) done(`/assets/${res.ids[keep]}`);
  };

  return (
    <EditorFrame
      asset={asset}
      title={t("geo.split.title")}
      map={
        <EditorMap
          shapes={shapes}
          fitKey={asset.id}
          fitIds={[asset.id]}
          editor={{ shape, snapTo: land.boundary ? [land.boundary] : [], onChange: (s) => (setDragging(null), setShape(s)), onPreview: (parts) => setDragging(parts[0]?.[0] ?? null) }}
        />
      }
    >
      <Card className="grid gap-3 p-4">
        <ShapeHint shape={shape} />
        <p className="text-sm text-muted">{t("geo.split.hint")}</p>
        <ShapeButtons shape={shape} onChange={(s) => (setDragging(null), setShape(s))} />
        <ProblemText problem={problem} />
      </Card>
      {pieces.length > 1 && (
        <Card className="grid gap-3 p-4">
          <h2 className="text-base font-bold">{t("geo.split.pieces", { n: pieces.length })}</h2>
          {pieces.map((g, i) => (
            <div key={i} className={cx("grid gap-2 rounded-card border p-3", i === keep ? "border-primary bg-primary-soft/40" : "border-line")}>
              <div className="flex items-center gap-2">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white" style={{ background: PIECE_COLORS[i % PIECE_COLORS.length] }} aria-hidden>
                  {letter(i)}
                </span>
                <span className="min-w-0 flex-1 font-semibold tabular-nums">{ha(areaHa(g))}</span>
                <label className="flex min-h-tap cursor-pointer items-center gap-2 text-sm font-semibold lg:min-h-9">
                  <input type="radio" name="keep" className="size-4 accent-primary" checked={i === keep} onChange={() => setKeep(i)} />
                  {t("geo.split.keep")}
                </label>
              </div>
              <Field label={t("geo.split.name", { letter: letter(i) })}>
                <Input value={nameOf(i)} onChange={(e) => setNames({ ...names, [i]: e.target.value })} maxLength={120} />
              </Field>
            </div>
          ))}
          <p className="text-sm text-muted">{t("geo.split.what")}</p>
        </Card>
      )}
      <SaveBar onSave={save} onCancel={() => done()} disabled={pieces.length < 2 || keep >= pieces.length || pieces.some((_, i) => !nameOf(i).trim())} busy={busy} label={t("geo.split.save")} />
    </EditorFrame>
  );
}

/** Joins this field with neighbours picked on the map or in the list; this one stays, with the joined outline. */
export function MergeTool(props: ToolProps) {
  const { asset, land, others, done } = props;
  const t = useT();
  const ha = useHa();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState(asset.name);
  const [busy, setBusy] = useState(false);
  const candidates = useMemo(() => {
    if (!land.boundary) return [];
    const mine = land.boundary;
    return others
      .filter((o) => o.land.boundary)
      .map((o) => ({ ...o, touches: areasTouch(mine, o.land.boundary!) }))
      .sort((a, b) => Number(b.touches) - Number(a.touches) || a.asset.name.localeCompare(b.asset.name));
  }, [others, land.boundary]);
  const chosen = candidates.filter((c) => picked.includes(c.asset.id));
  const merged = useMemo(() => {
    const outlines = land.boundary ? [land.boundary, ...candidates.filter((c) => picked.includes(c.asset.id)).map((c) => c.land.boundary!)] : [];
    if (outlines.length < 2) return null;
    try {
      return { geometry: unionAreas(outlines), connected: areasConnected(outlines) };
    } catch {
      return null;
    }
  }, [picked, candidates, land.boundary]);
  const toggle = (id: string) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const shapes: MapShape[] = [
    ...candidates.map((c): MapShape => ({ id: c.asset.id, geometry: c.land.boundary!, tone: "field", label: c.asset.name, selected: picked.includes(c.asset.id) })),
    ...(land.boundary ? [{ id: asset.id, geometry: land.boundary, tone: "field" as const, label: asset.name, selected: true }] : []),
    ...(merged?.geometry && merged.connected ? [{ id: "merged", geometry: merged.geometry, tone: "preview" as const }] : []),
  ];

  const save = async () => {
    if (!(await confirm({ title: t("geo.merge.confirmTitle"), message: t("geo.merge.confirmText", { names: chosen.map((c) => c.asset.name).join(", "), name }), confirmLabel: t("geo.merge.save") }))) return;
    setBusy(true);
    const res = await act(() => orgApi.post("/fields/merge", { fieldIds: [asset.id, ...picked], name: name.trim() || null }), t("geo.merge.saved"));
    setBusy(false);
    if (res) done(`/assets/${res.id}`);
  };

  return (
    <EditorFrame asset={asset} title={t("geo.merge.title")} map={<EditorMap shapes={shapes} fitKey={asset.id} fitIds={[asset.id, ...candidates.filter((c) => c.touches).map((c) => c.asset.id)]} onShapeClick={(id) => id !== asset.id && toggle(id)} />}>
      <Card className="grid gap-3 p-4">
        <p className="text-sm text-muted">{t("geo.merge.hint")}</p>
        {candidates.length ? (
          <ul className="grid gap-1.5">
            {candidates.map((c) => (
              <li key={c.asset.id}>
                <label className="flex min-h-tap cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-surface-2">
                  <input type="checkbox" className="size-5 accent-primary" checked={picked.includes(c.asset.id)} onChange={() => toggle(c.asset.id)} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{c.asset.name}</span>
                  {c.touches && <span className="shrink-0 text-xs font-bold text-primary-ink">{t("geo.merge.neighbour")}</span>}
                  <span className="shrink-0 text-sm text-muted">{ha(c.land.areaHa)}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm font-semibold">{t("geo.merge.none")}</p>
        )}
        {merged && !merged.connected && (
          <p role="alert" className="flex gap-2 rounded-card bg-warn-soft p-3 text-sm font-semibold text-warn">
            <AlertTriangle size={17} aria-hidden className="mt-0.5 shrink-0" />
            {t("err.fields_not_adjacent")}
          </p>
        )}
        {merged?.connected && merged.geometry && (
          <div className="flex items-center gap-2">
            <Check size={18} className="text-primary" aria-hidden />
            <Figure label={t("geo.merge.area")} value={ha(areaHa(merged.geometry))} />
          </div>
        )}
        <Field label={t("geo.merge.name")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        <p className="text-sm text-muted">{t("geo.merge.what")}</p>
      </Card>
      <SaveBar onSave={save} onCancel={() => done()} disabled={!picked.length || !merged?.connected || !name.trim()} busy={busy} label={t("geo.merge.save")} />
    </EditorFrame>
  );
}
