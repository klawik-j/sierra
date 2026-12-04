import { CheckCircle2, Plus } from "lucide-react";
import { canCompleteTreatment, type TicketDetailDto } from "@sierra/shared";
import { Button, cx, tapHeight } from "../../core/ui";
import { useForms } from "../../core/forms";
import { todayStr } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAssets } from "../assets";
import { useCrops, useTreatments } from "./queries";
import { TreatmentLog } from "./Records";

/** Local calendar day of a timestamp. */
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Treatments of a ticket on fields. Once the work is done this asks for the record, with the fields, the day and the
 * ticket filled in, so the treatment log grows out of the work people already mark as done. A ticket made from a plan
 * offers to mark the plan done instead, with the day the ticket was finished and who worked on it.
 */
export function TicketTreatments({ ticket }: { ticket: TicketDetailDto }) {
  const t = useT();
  const { can, actor, user, activeMembers } = useOrg();
  const forms = useForms();
  const assets = useAssets();
  const fields = (assets.data ?? []).filter((a) => a.kind === "field" && ticket.assetIds.includes(a.id));
  const treatments = useTreatments({ ticketId: ticket.id }, fields.length > 0).data ?? [];
  const crops = useCrops().data ?? [];
  if (!fields.length) return null;
  const record = can("fieldwork.record");
  const done = ticket.status === "done";
  const missing = fields.filter((f) => !treatments.some((x) => x.fieldId === f.id));
  const planned = treatments.filter((x) => x.status === "planned");
  if (!treatments.length && !record) return null;
  const date = ticket.completedAt ? localDay(ticket.completedAt) : todayStr();
  const worker = ticket.assigneeIds.find((id) => activeMembers.some((m) => m.userId === id)) ?? user.id;
  const ask = done && !treatments.length;
  return (
    <section className="grid grid-cols-1 gap-2.5">
      <h3 className="flex min-h-8 items-center text-sm font-bold uppercase tracking-wide text-muted">{t("fieldwork.ticketTitle")}</h3>
      {done && planned.length > 0 && canCompleteTreatment(actor) && (
        <div className="grid grid-cols-1 gap-2 rounded-card border border-primary bg-primary-soft p-3">
          <p className="text-sm font-semibold text-primary-ink">{t("plan.ticketDone")}</p>
          <div>
            <Button className={tapHeight} variant="primary" icon={<CheckCircle2 size={17} aria-hidden />} onClick={() => forms.open({ kind: "treatmentDone", items: planned, date, performedBy: worker })}>
              {t("plan.markDone")}
            </Button>
          </div>
        </div>
      )}
      {treatments.length > 0 && <TreatmentLog treatments={treatments} crops={crops} />}
      {record && missing.length > 0 && (
        <div className={cx("grid grid-cols-1 gap-2", ask && "rounded-card border border-primary bg-primary-soft p-3")}>
          {ask && <p className="text-sm font-semibold text-primary-ink">{t("fieldwork.ticketDone")}</p>}
          <div className="flex flex-wrap gap-2">
            {missing.length > 1 && (
              <Button size="sm" className={tapHeight} variant={done ? "primary" : "secondary"} icon={<Plus size={16} aria-hidden />} onClick={() => forms.open({ kind: "treatment", preset: { fieldIds: missing.map((f) => f.id), ticketId: ticket.id, date } })}>
                {t("plan.ticketFields", { n: missing.length })}
              </Button>
            )}
            {missing.map((f) => (
              <Button key={f.id} size="sm" className={tapHeight} variant={done && missing.length === 1 ? "primary" : "secondary"} icon={<Plus size={16} aria-hidden />} onClick={() => forms.open({ kind: "treatment", preset: { fieldId: f.id, ticketId: ticket.id, date } })}>
                {t("fieldwork.ticketField", { field: f.name })}
              </Button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
