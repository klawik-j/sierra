import { CalendarPlus, Copy, MapPinned } from "lucide-react";
import type { ReactNode } from "react";
import { canPlanTreatment, type TreatmentDto } from "@sierra/shared";
import { Modal } from "../../core/ui";
import { useForms } from "../../core/forms";
import { todayStr, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { nextYear } from "./plan";

function Option({ icon, title, hint, onClick }: { icon: ReactNode; title: string; hint: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="flex min-h-16 w-full items-center gap-3.5 rounded-card border border-line bg-surface px-3.5 py-2.5 text-left shadow-raise transition-colors duration-150 hover:border-primary hover:bg-primary-soft">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary-ink">{icon}</span>
        <span className="min-w-0">
          <span className="block text-base font-bold">{title}</span>
          <span className="block text-sm text-muted">{hint}</span>
        </span>
      </button>
    </li>
  );
}

/**
 * Copies a treatment (or all fields of a group) into a new form to review before saving: the same fields next season,
 * the same work on other fields, or the same fields again today. A copy dated ahead is a plan.
 */
export function CopyTreatment({ items, onClose }: { items: TreatmentDto[]; onClose: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const forms = useForms();
  const { actor } = useOrg();
  const first = items[0]!;
  const fieldIds = [...new Set(items.map((x) => x.fieldId))];
  const later = nextYear(first.date);
  const copy = (preset: { fieldIds: string[]; date: string; pickFields?: boolean }) => {
    onClose();
    forms.open({ kind: "treatment", preset: { ...preset, kind: first.kind, template: items } });
  };
  return (
    <Modal open onTop onClose={onClose} title={t("plan.copyTitle")}>
      <ul className="-mx-1 grid grid-cols-1 gap-1.5 pb-1">
        {(canPlanTreatment(actor) || later <= todayStr()) && <Option icon={<CalendarPlus size={22} aria-hidden />} title={t("plan.copyNextSeason")} hint={t("plan.copyNextSeasonHint", { date: fmt.day(later), n: fieldIds.length })} onClick={() => copy({ fieldIds, date: later })} />}
        <Option icon={<MapPinned size={22} aria-hidden />} title={t("plan.copyOtherFields")} hint={t("plan.copyOtherFieldsHint")} onClick={() => copy({ fieldIds: [], date: todayStr(), pickFields: true })} />
        <Option icon={<Copy size={22} aria-hidden />} title={t("plan.copySameFields")} hint={t("plan.copySameFieldsHint", { n: fieldIds.length })} onClick={() => copy({ fieldIds, date: todayStr() })} />
      </ul>
    </Modal>
  );
}
