import { Plus } from "lucide-react";
import type { TicketDetailDto } from "@sierra/shared";
import { Button, cx, tapHeight } from "../../core/ui";
import { useForms } from "../../core/forms";
import { todayStr } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAssets } from "../assets";
import { useCrops, useTreatments } from "./queries";
import { TreatmentList } from "./Records";

/** Local calendar day of a timestamp. */
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Treatments recorded from a ticket on a field. Once the work is done this asks for the record, with the field, the day
 * and the ticket filled in, so the treatment log grows out of the work people already mark as done.
 */
export function TicketTreatments({ ticket }: { ticket: TicketDetailDto }) {
  const t = useT();
  const { can } = useOrg();
  const forms = useForms();
  const assets = useAssets();
  const fields = (assets.data ?? []).filter((a) => a.kind === "field" && ticket.assetIds.includes(a.id));
  const treatments = useTreatments({ ticketId: ticket.id }, fields.length > 0).data ?? [];
  const crops = useCrops().data ?? [];
  if (!fields.length) return null;
  const record = can("fieldwork.record");
  const done = ticket.status === "done";
  const missing = fields.filter((f) => !treatments.some((x) => x.fieldId === f.id));
  if (!treatments.length && !record) return null;
  const date = ticket.completedAt ? localDay(ticket.completedAt) : todayStr();
  return (
    <section className="grid grid-cols-1 gap-2.5">
      <h3 className="flex min-h-8 items-center text-sm font-bold uppercase tracking-wide text-muted">{t("fieldwork.ticketTitle")}</h3>
      {treatments.length > 0 && <TreatmentList treatments={treatments} crops={crops} />}
      {record && missing.length > 0 && (
        <div className={cx("grid grid-cols-1 gap-2", done && !treatments.length && "rounded-card border border-primary bg-primary-soft p-3")}>
          {done && !treatments.length && <p className="text-sm font-semibold text-primary-ink">{t("fieldwork.ticketDone")}</p>}
          <div className="flex flex-wrap gap-2">
            {missing.map((f) => (
              <Button key={f.id} size="sm" className={tapHeight} variant={done ? "primary" : "secondary"} icon={<Plus size={16} aria-hidden />} onClick={() => forms.open({ kind: "treatment", preset: { fieldId: f.id, ticketId: ticket.id, date } })}>
                {t("fieldwork.ticketField", { field: f.name })}
              </Button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
