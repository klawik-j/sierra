import { AlertTriangle, Info, Plus } from "lucide-react";
import { hintLevel, type CropDto, type RotationHint } from "@sierra/shared";
import { Button, cx, Modal } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { CropChip } from "./CropChip";
import { hintText, hintTitle } from "./hints";
import type { RotationRow } from "./grid";

/** A hint with its explanation. */
export function HintItem({ hint, field }: { hint: RotationHint; field?: string }) {
  const t = useT();
  const warn = hintLevel(hint) === "warn";
  const Icon = warn ? AlertTriangle : Info;
  return (
    <li className={cx("flex gap-2.5 rounded-control p-3", warn ? "bg-warn-soft" : "bg-info-soft")}>
      <Icon size={18} className={cx("mt-0.5 shrink-0", warn ? "text-warn" : "text-info")} aria-hidden />
      <span className="min-w-0">
        <span className="block font-bold">
          {field && <span>{field} · </span>}
          {hintTitle(t, hint)}
          {field && <span className="font-semibold text-muted"> · {t("fieldwork.season", { year: hint.season })}</span>}
        </span>
        <span className="block text-sm">{hintText(t, hint)}</span>
      </span>
    </li>
  );
}

/** "A hint, not ARiMR's decision." */
export function HintDisclaimer({ className }: { className?: string }) {
  const t = useT();
  return <p className={cx("text-xs text-muted", className)}>{t("rotation.disclaimer")}</p>;
}

/** One field in one season: its crops (a tap edits one), adding another, and the season's hints explained. */
export function CellSheet({ row, season, hints, onClose, onEdit, onAdd }: { row: RotationRow; season: number; hints: readonly RotationHint[]; onClose: () => void; onEdit?: (crop: CropDto) => void; onAdd?: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const crops = row.cells.get(season) ?? [];
  return (
    <Modal
      open
      onClose={onClose}
      title={`${row.name} · ${t("fieldwork.season", { year: season })}`}
      footer={
        <>
          {onAdd && (
            <Button className="mr-auto" icon={<Plus size={17} aria-hidden />} onClick={onAdd}>
              {crops.length ? t("rotation.addCrop") : t("rotation.setCrop")}
            </Button>
          )}
          <Button variant="primary" onClick={onClose}>
            {t("common.close")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {crops.length ? (
          <ul className="grid gap-2">
            {crops.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2">
                <CropChip crop={c} onClick={onEdit ? () => onEdit(c) : undefined} className="min-h-tap px-3.5 text-[0.9375rem]" />
                <span className="text-sm text-muted">
                  {[c.areaHa ? fmt.ha(c.areaHa) : null, c.plannedYield ? t("rotation.planPerHa", { value: `${fmt.number(c.plannedYield)} ${t(`yieldUnit.${c.plannedUnit}`)}` }) : null].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">{t("rotation.noCrop")}</p>
        )}
        {hints.length > 0 && (
          <div className="grid gap-2">
            <ul className="grid gap-2">
              {hints.map((h, i) => (
                <HintItem key={i} hint={h} />
              ))}
            </ul>
            <HintDisclaimer />
          </div>
        )}
      </div>
    </Modal>
  );
}
