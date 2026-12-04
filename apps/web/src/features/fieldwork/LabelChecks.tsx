import { BookOpen } from "lucide-react";
import { useState } from "react";
import { labelCheck, usesForCrop, type CropCode, type LabelIssue, type ProductDto, type RegisterEntryDto } from "@sierra/shared";
import { Button, Chip, Modal, tapHeight } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT, type TFn } from "../../core/i18n";
import { LabelNote, LabelUses, RegisterBadge, RegisterNote, useRegisterEntry } from "../products";

/** One issue as a sentence: "The label does not cover: Potatoes", "Dose above the label: max 2 l/ha (Winter wheat)". */
export function issueText(t: TFn, fmt: { day: (d: string) => string; number: (n: number) => string }, issue: LabelIssue) {
  switch (issue.kind) {
    case "crop":
      return t("label.crop", { crop: t(`crop.${issue.crop}`) });
    case "dose":
      return issue.crop ? t("label.dose", { max: fmt.number(issue.max), unit: t(`unit.${issue.unit}`), crop: t(`crop.${issue.crop}`) }) : t("label.doseAny", { max: fmt.number(issue.max), unit: t(`unit.${issue.unit}`) });
    case "status":
      return issue.status === "withdrawn" ? t("label.withdrawn", { date: issue.until ? fmt.day(issue.until) : "" }) : t("label.expired", { date: issue.until ? fmt.day(issue.until) : "" });
    case "ending":
      return t("label.ending", { date: issue.until ? fmt.day(issue.until) : "" });
  }
}

/**
 * Under a product line of the treatment form: what the label says about this crop, dose and day, as warnings that do
 * not block saving, and the label itself one tap away. A plant protection product not linked to the register says so.
 */
export function LineLabel({ product, crops, day, dose }: { product: ProductDto; crops: CropCode[]; day: string; dose: number | null }) {
  const t = useT();
  const fmt = useFmt();
  const entry = useRegisterEntry(product.register?.id);
  const [open, setOpen] = useState(false);
  if (!product.register) return product.kind === "plant_protection" ? <p className="mt-2 text-xs text-muted">{t("label.notLinked")}</p> : null;
  if (!entry.data) return null;
  const issues = labelCheck(entry.data, { day, crops, dose, unit: product.unit });
  const checked = crops.filter((c) => usesForCrop(entry.data.uses, c)?.length);
  return (
    <div className="mt-2 grid gap-1.5" data-testid="label-check">
      {issues.map((issue, i) => (
        <LabelNote key={i} tone={issue.kind === "ending" ? "warn" : "danger"}>
          {issueText(t, fmt, issue)}
        </LabelNote>
      ))}
      {!issues.length && checked.length > 0 && <LabelNote tone="ok">{t("label.ok", { crops: checked.map((c) => t(`crop.${c}`)).join(", ") })}</LabelNote>}
      <Button size="sm" variant="ghost" className={`-ml-2 justify-self-start ${tapHeight}`} icon={<BookOpen size={15} aria-hidden />} onClick={() => setOpen(true)}>
        {t("label.show")}
      </Button>
      {open && <LabelSheet entry={entry.data} crops={crops} day={day} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** The label of a register product: its uses on the treatment's crops first, every use a tap away. */
export function LabelSheet({ entry, crops, day, onClose }: { entry: RegisterEntryDto; crops: CropCode[]; day?: string; onClose: () => void }) {
  const t = useT();
  const distinct = [...new Set(crops)];
  const matched = distinct.map((c) => usesForCrop(entry.uses, c)).filter((u) => u !== null);
  const forCrops = [...new Set(matched.flat())];
  const [all, setAll] = useState(!matched.length);
  const shown = all ? entry.uses : forCrops;
  return (
    <Modal open onTop onClose={onClose} title={t("label.title", { name: entry.name })} size="lg">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        <RegisterBadge entry={entry} day={day} />
        <span>{[entry.registrationNo, entry.substances].filter(Boolean).join(" · ")}</span>
      </p>
      {matched.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Chip className={tapHeight} active={!all} onClick={() => setAll(false)}>
            {t("label.forCrops", { crops: distinct.map((c) => t(`crop.${c}`)).join(", "), n: forCrops.length })}
          </Chip>
          <Chip className={tapHeight} active={all} onClick={() => setAll(true)}>
            {t("label.allUses", { n: entry.uses.length })}
          </Chip>
        </div>
      )}
      <div className="mt-3">
        {!all && !forCrops.length ? <p className="text-sm font-semibold text-danger">{t("label.noUseForCrops")}</p> : <LabelUses uses={shown} />}
      </div>
      <RegisterNote className="mt-3" />
    </Modal>
  );
}
