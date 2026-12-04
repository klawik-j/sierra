import { Check, MapPinned } from "lucide-react";
import { useMemo, useState } from "react";
import type { TreatmentKind } from "@sierra/shared";
import { Button, cx, EmptyState, Modal } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { FieldsIcon, useAssets } from "../assets";
import { LandMap, useFields, type MapShape } from "../fields";
import { cropColor, cropName } from "./labels";
import { cropGroups, suggestedCrops, toggleAll } from "./plan";
import { useCrops } from "./queries";

/**
 * Picks the fields a treatment is done on: on the map (a tap toggles a field; each is coloured by the crop it grows
 * for this work) or in the list, and a whole crop at once ("every field with winter wheat") with one tap on its chip.
 */
export function FieldPicker({ selected, date, kind, multiple = true, onClose, onDone }: { selected: string[]; date: string; kind: TreatmentKind; multiple?: boolean; onClose: () => void; onDone: (ids: string[]) => void }) {
  const t = useT();
  const fmt = useFmt();
  const assets = useAssets();
  const land = useFields();
  const crops = useCrops();
  const [picked, setPicked] = useState(selected);
  const fields = useMemo(() => (assets.data ?? []).filter((a) => a.kind === "field"), [assets.data]);
  const landOf = useMemo(() => new Map((land.data ?? []).map((l) => [l.assetId, l])), [land.data]);
  const suggested = useMemo(
    () =>
      suggestedCrops(
        fields.map((f) => f.id),
        crops.data ?? [],
        date,
        kind,
      ),
    [fields, crops.data, date, kind],
  );
  const groups = useMemo(
    () =>
      cropGroups(
        fields.map((f) => f.id),
        suggested,
      ),
    [fields, suggested],
  );
  const toggle = (id: string) => setPicked((p) => (!multiple ? [id] : p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const shapes = useMemo<MapShape[]>(
    () =>
      fields.flatMap((f) => {
        const boundary = landOf.get(f.id)?.boundary;
        return boundary ? [{ id: f.id, geometry: boundary, tone: "field" as const, label: f.name, color: cropColor(suggested.get(f.id)), selected: picked.includes(f.id) }] : [];
      }),
    [fields, landOf, suggested, picked],
  );
  const area = picked.reduce((sum, id) => sum + (landOf.get(id)?.areaHa ?? 0), 0);
  const groupLabel = (key: string, crop: (typeof groups)[number]["crop"]) => (crop ? cropName(t, { crop: crop.crop, name: key.startsWith("other:") ? crop.name : null }) : t("plan.noCrop"));

  return (
    <Modal
      open
      onTop
      size="xl"
      onClose={onClose}
      title={multiple ? t("plan.pickFields") : t("plan.pickField")}
      footer={
        <>
          <p className="mr-auto flex min-h-tap items-center text-sm font-semibold text-muted" aria-live="polite">
            {picked.length ? t("plan.summary", { n: picked.length, area: fmt.ha(Math.round(area * 1e4) / 1e4) }) : t("plan.noneYet")}
          </p>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" icon={<Check size={17} aria-hidden />} onClick={() => onDone(fields.filter((f) => picked.includes(f.id)).map((f) => f.id))}>
            {t("plan.done")}
          </Button>
        </>
      }
    >
      {assets.data && !fields.length ? (
        <EmptyState icon={<FieldsIcon size={22} aria-hidden />} title={t("crops.noFields")} text={t("crops.noFieldsText")} />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {shapes.length > 0 ? (
            <LandMap shapes={shapes} fitKey={shapes.map((s) => s.id).join()} interaction="full" onShapeClick={toggle} className="h-[36dvh] min-h-56 lg:h-[30rem]" />
          ) : (
            <p className="flex items-center gap-2 rounded-card border border-dashed border-line p-4 text-sm text-muted lg:h-[30rem] lg:items-start">
              <MapPinned size={18} aria-hidden className="shrink-0" />
              {t("plan.noMap")}
            </p>
          )}
          <div className="grid min-w-0 content-start gap-3">
            {multiple && groups.length > 0 && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("plan.byCrop")}>
                {groups.map((g) => {
                  const all = g.fieldIds.every((id) => picked.includes(id));
                  return (
                    <button
                      key={g.key}
                      type="button"
                      aria-pressed={all}
                      onClick={() => setPicked((p) => toggleAll(p, g.fieldIds))}
                      className={cx(
                        "inline-flex min-h-tap items-center gap-2 rounded-full border px-3.5 text-sm font-bold transition-colors duration-150",
                        all ? "border-primary bg-primary-soft text-primary-ink" : "border-line bg-surface text-fg hover:bg-surface-2",
                      )}
                    >
                      <span className="size-3 shrink-0 rounded-full ring-1 ring-black/15" style={{ background: cropColor(g.crop) }} aria-hidden />
                      {groupLabel(g.key, g.crop)}
                      <span className="font-semibold text-muted">· {g.fieldIds.length}</span>
                    </button>
                  );
                })}
              </div>
            )}
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line">
              {fields.map((f) => {
                const on = picked.includes(f.id);
                const crop = suggested.get(f.id);
                const fieldArea = landOf.get(f.id)?.areaHa;
                return (
                  <li key={f.id}>
                    <button type="button" role={multiple ? "checkbox" : "radio"} aria-checked={on} onClick={() => toggle(f.id)} className={cx("flex min-h-tap w-full items-center gap-3 px-3.5 py-2 text-left", on ? "bg-primary-soft" : "hover:bg-surface-2")}>
                      <span className={cx("flex size-6 shrink-0 items-center justify-center border-2", multiple ? "rounded-md" : "rounded-full", on ? "border-primary bg-primary text-on-primary" : "border-line-strong")} aria-hidden>
                        {on && <Check size={15} strokeWidth={3} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{f.name}</span>
                        <span className="flex items-center gap-1.5 text-sm text-muted">
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: cropColor(crop) }} aria-hidden />
                          {crop ? cropName(t, crop) : t("plan.noCrop")}
                        </span>
                      </span>
                      {fieldArea ? <span className="shrink-0 text-sm font-semibold text-muted">{fmt.ha(fieldArea)}</span> : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </Modal>
  );
}
