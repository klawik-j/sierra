import { ClipboardList } from "lucide-react";
import type { ReactNode } from "react";
import { canEditFieldRecord, type CropDto, type TreatmentDto, type YieldDto } from "@sierra/shared";
import { Badge, cx } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { TreatmentCost } from "../economics";
import { useTicketDrawer, useTickets } from "../tickets";
import { cropName, treatmentIcons } from "./labels";

/** A row that opens its record for editing when the user may change it. */
function Row({ onOpen, children }: { onOpen?: () => void; children: ReactNode }) {
  const className = "flex w-full items-start gap-3 px-4 py-3 text-left";
  return onOpen ? (
    <button type="button" onClick={onOpen} className={cx(className, "hover:bg-surface-2")}>
      {children}
    </button>
  ) : (
    <div className={className}>{children}</div>
  );
}

function TicketBadge({ ticketId }: { ticketId: string | null }) {
  const tickets = useTickets();
  const drawer = useTicketDrawer();
  const ticket = ticketId ? tickets.data?.find((x) => x.id === ticketId) : undefined;
  if (!ticket) return null;
  return (
    <button type="button" onClick={() => drawer.open(ticket.id)} className="inline-flex min-h-9 items-center max-lg:min-h-tap">
      <Badge tone="info" icon={<ClipboardList size={12} aria-hidden />}>
        {ticket.key}
      </Badge>
    </button>
  );
}

/** Treatments, newest first. `showField` for lists that span fields. */
export function TreatmentList({ treatments, crops, showField }: { treatments: TreatmentDto[]; crops: CropDto[]; showField?: boolean }) {
  const t = useT();
  const fmt = useFmt();
  const forms = useForms();
  const { actor, member } = useOrg();
  const cropById = new Map(crops.map((c) => [c.id, c]));
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
      {treatments.map((x) => {
        const Icon = treatmentIcons[x.kind];
        const crop = x.cropId ? cropById.get(x.cropId) : undefined;
        const who = member(x.performedBy)?.name;
        return (
          <li key={x.id} className="flex items-start">
            <Row onOpen={canEditFieldRecord(actor, x.createdBy) ? () => forms.open({ kind: "treatment", treatment: x }) : undefined}>
              <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary-ink">
                <Icon size={18} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-bold">
                  {t(`treatmentKind.${x.kind}`)}
                  {showField && <span className="font-semibold text-muted"> · {x.fieldName}</span>}
                </span>
                <span className="block text-sm text-muted">{[fmt.day(x.date) + (x.startTime ? `, ${x.startTime}` : ""), crop && cropName(t, crop), fmt.ha(x.areaHa)].filter(Boolean).join(" · ")}</span>
                {x.products.length > 0 && (
                  <span className="mt-1 grid gap-0.5">
                    {x.products.map((p, i) => (
                      <span key={i} className="block text-sm">
                        <span className="font-semibold">{p.productName}</span>{" "}
                        <span className="text-muted">
                          {fmt.number(p.dose)} {t(`unit.${p.unit}`)}/ha · {fmt.number(p.quantity)} {t(`unit.${p.unit}`)}
                        </span>
                      </span>
                    ))}
                  </span>
                )}
                <TreatmentCost treatmentId={x.id} />
                {(x.reason || who) && <span className="mt-1 block text-xs text-muted">{[x.reason, who && t("treatment.by", { name: who })].filter(Boolean).join(" · ")}</span>}
              </span>
            </Row>
            <span className="shrink-0 py-2.5 pr-3">
              <TicketBadge ticketId={x.ticketId} />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function YieldList({ yields, crops, showField }: { yields: YieldDto[]; crops: CropDto[]; showField?: boolean }) {
  const t = useT();
  const fmt = useFmt();
  const forms = useForms();
  const { actor } = useOrg();
  const cropById = new Map(crops.map((c) => [c.id, c]));
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
      {yields.map((y) => {
        const crop = y.cropId ? cropById.get(y.cropId) : undefined;
        const unit = t(`yieldUnit.${y.unit}`);
        return (
          <li key={y.id}>
            <Row onOpen={canEditFieldRecord(actor, y.createdBy) ? () => forms.open({ kind: "yield", record: y }) : undefined}>
              <span className="min-w-0 flex-1">
                <span className="block text-[0.9375rem] font-bold">
                  {fmt.number(y.quantity)} {unit}
                  <span className="font-semibold text-muted"> · {t("yield.perHa", { value: `${fmt.number(Math.round((y.quantity / y.areaHa) * 100) / 100)} ${unit}` })}</span>
                </span>
                <span className="block text-sm text-muted">
                  {[showField && y.fieldName, crop && cropName(t, crop), y.output !== "main" && t(`yieldOutput.${y.output}`), fmt.ha(y.areaHa), y.date && fmt.day(y.date), y.moisturePct !== null && `${fmt.number(y.moisturePct)}%`].filter(Boolean).join(" · ")}
                </span>
              </span>
            </Row>
          </li>
        );
      })}
    </ul>
  );
}
