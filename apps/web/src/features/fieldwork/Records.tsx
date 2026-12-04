import { CalendarClock, CheckCircle2, ChevronDown, ClipboardList, Copy, Send } from "lucide-react";
import { useState, type ReactNode } from "react";
import { canCompleteTreatment, canEditFieldRecord, canPlanTreatment, type CropDto, type ProductUnit, type TreatmentDto, type YieldDto } from "@sierra/shared";
import { Badge, Button, cx, IconButton } from "../../core/ui";
import { useForms } from "../../core/forms";
import { todayStr, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { TreatmentCost } from "../economics";
import { useTicketDrawer, useTickets } from "../tickets";
import { CopyTreatment } from "./CopyTreatment";
import { cropName, treatmentIcons } from "./labels";
import { entryTotals, groupEntries, planTicket } from "./plan";

/** A row that opens its record for editing when the user may change it. */
function Row({ onOpen, children, label }: { onOpen?: () => void; children: ReactNode; label?: string }) {
  const className = "flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left";
  return onOpen ? (
    <button type="button" onClick={onOpen} aria-label={label} className={cx(className, "hover:bg-surface-2")}>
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

function KindIcon({ x }: { x: TreatmentDto }) {
  const Icon = treatmentIcons[x.kind];
  return (
    <span className={cx("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-control", x.status === "planned" ? "bg-info-soft text-info" : "bg-primary-soft text-primary-ink")}>
      <Icon size={18} aria-hidden />
    </span>
  );
}

/** "Zaplanowany" and, once its day has passed, "Po terminie". */
function PlanBadge({ x }: { x: TreatmentDto }) {
  const t = useT();
  if (x.status !== "planned") return null;
  const late = x.date < todayStr();
  return (
    <Badge tone={late ? "danger" : "info"} icon={<CalendarClock size={12} aria-hidden />} className="ml-1.5 align-middle">
      {late ? t("plan.overdue") : t("treatmentStatus.planned")}
    </Badge>
  );
}

/**
 * What can be done with a treatment straight from the list: a plan is marked done (one tap opens the confirmation) or
 * handed to a worker as a ticket; any treatment can be copied.
 */
function Actions({ items, crops }: { items: TreatmentDto[]; crops: Map<string, CropDto> }) {
  const t = useT();
  const fmt = useFmt();
  const forms = useForms();
  const { actor, can } = useOrg();
  const tickets = useTickets();
  const [copying, setCopying] = useState(false);
  const first = items[0]!;
  const planned = first.status === "planned";
  const ticketLive = items.some((x) => x.ticketId && tickets.data?.some((k) => k.id === x.ticketId));
  const handOut = () => {
    const text = planTicket(t, fmt, items, (x) => {
      const crop = x.cropId ? crops.get(x.cropId) : undefined;
      return crop ? cropName(t, crop) : null;
    });
    forms.open({ kind: "ticket", preset: { ...text, assetIds: [...new Set(items.map((x) => x.fieldId))], dueDate: first.date, treatmentIds: items.map((x) => x.id) } });
  };
  return (
    <>
      {planned && canCompleteTreatment(actor) && (
        <Button size="sm" variant="primary" className="max-lg:min-h-tap" icon={<CheckCircle2 size={16} aria-hidden />} onClick={() => forms.open({ kind: "treatmentDone", items })}>
          {t("plan.markDone")}
        </Button>
      )}
      {planned && !ticketLive && canPlanTreatment(actor) && can("tickets.create") && (
        <Button size="sm" className="max-lg:min-h-tap" icon={<Send size={16} aria-hidden />} onClick={handOut}>
          {t("plan.toTicket")}
        </Button>
      )}
      {can("fieldwork.record") && (
        <IconButton label={t("plan.copy")} onClick={() => setCopying(true)}>
          <Copy size={18} aria-hidden />
        </IconButton>
      )}
      {copying && <CopyTreatment items={items} onClose={() => setCopying(false)} />}
    </>
  );
}

function Products({ lines }: { lines: { productName: string; unit: ProductUnit; dose: number | null; quantity: number }[] }) {
  const t = useT();
  const fmt = useFmt();
  if (!lines.length) return null;
  return (
    <span className="mt-1 grid gap-0.5">
      {lines.map((p, i) => (
        <span key={i} className="block text-sm">
          <span className="font-semibold">{p.productName}</span>{" "}
          <span className="text-muted">
            {p.dose !== null && `${fmt.number(p.dose)} ${t(`unit.${p.unit}`)}/ha · `}
            {fmt.number(p.quantity)} {t(`unit.${p.unit}`)}
          </span>
        </span>
      ))}
    </span>
  );
}

function Who({ x }: { x: TreatmentDto }) {
  const t = useT();
  const { member } = useOrg();
  const who = member(x.performedBy)?.name;
  if (!x.reason && !who) return null;
  return <span className="mt-1 block text-xs text-muted">{[x.reason, who && t(x.status === "planned" ? "plan.by" : "treatment.by", { name: who })].filter(Boolean).join(" · ")}</span>;
}

function SingleEntry({ x, crops, showField }: { x: TreatmentDto; crops: Map<string, CropDto>; showField?: boolean }) {
  const t = useT();
  const fmt = useFmt();
  const forms = useForms();
  const { actor } = useOrg();
  const crop = x.cropId ? crops.get(x.cropId) : undefined;
  return (
    <li>
      <div className="flex items-start">
        <Row onOpen={canEditFieldRecord(actor, x.createdBy) ? () => forms.open({ kind: "treatment", treatment: x }) : undefined}>
          <KindIcon x={x} />
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] font-bold">
              {t(`treatmentKind.${x.kind}`)}
              {showField && <span className="font-semibold text-muted"> · {x.fieldName}</span>}
              <PlanBadge x={x} />
            </span>
            <span className="block text-sm text-muted">{[fmt.day(x.date) + (x.startTime ? `, ${x.startTime}` : ""), crop && cropName(t, crop), fmt.ha(x.areaHa)].filter(Boolean).join(" · ")}</span>
            <Products lines={x.products} />
            <TreatmentCost treatmentIds={[x.id]} />
            <Who x={x} />
          </span>
        </Row>
        <span className="flex shrink-0 items-center gap-1 py-1.5 pr-2">
          <TicketBadge ticketId={x.ticketId} />
          {x.status === "done" && <Actions items={[x]} crops={crops} />}
        </span>
      </div>
      {x.status === "planned" && (
        <div className="flex flex-wrap items-center gap-2 pb-3 pl-16 pr-3">
          <Actions items={[x]} crops={crops} />
        </div>
      )}
    </li>
  );
}

/** A treatment saved on several fields: one entry with the totals ("Oprysk – 4 pola, 52,3 ha"), opening to its fields. */
function GroupEntry({ items, crops }: { items: TreatmentDto[]; crops: Map<string, CropDto> }) {
  const t = useT();
  const fmt = useFmt();
  const forms = useForms();
  const { actor } = useOrg();
  const [open, setOpen] = useState(false);
  const first = items[0]!;
  const totals = entryTotals(items);
  const cropNames = [...new Set(items.flatMap((x) => (x.cropId && crops.get(x.cropId) ? [cropName(t, crops.get(x.cropId)!)] : [])))];
  const title = t("plan.groupTitle", { kind: t(`treatmentKind.${first.kind}`), n: totals.fields, area: fmt.ha(totals.areaHa) });
  const editable = items.every((x) => canEditFieldRecord(actor, x.createdBy));
  return (
    <li>
      <div className="flex items-start">
        <Row label={title} onOpen={editable ? () => forms.open({ kind: "treatment", group: items }) : undefined}>
          <KindIcon x={first} />
          <span className="min-w-0 flex-1">
            <span className="block text-[0.9375rem] font-bold">
              {title}
              <PlanBadge x={first} />
            </span>
            <span className="block text-sm text-muted">{[fmt.day(first.date) + (first.startTime ? `, ${first.startTime}` : ""), cropNames.join(", ")].filter(Boolean).join(" · ")}</span>
            <Products lines={totals.products} />
            <TreatmentCost treatmentIds={items.map((x) => x.id)} />
            <Who x={first} />
          </span>
        </Row>
        <span className="flex shrink-0 items-center gap-1 py-1.5 pr-2">
          <TicketBadge ticketId={first.ticketId} />
          {first.status === "done" && <Actions items={items} crops={crops} />}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 pb-3 pl-16 pr-3">
        {first.status === "planned" && <Actions items={items} crops={crops} />}
        <Button size="sm" variant="ghost" className="max-lg:min-h-tap" aria-expanded={open} icon={<ChevronDown size={16} aria-hidden className={cx("transition-transform", open && "rotate-180")} />} onClick={() => setOpen((v) => !v)}>
          {t("plan.showFields", { n: items.length })}
        </Button>
      </div>
      {open && (
        <ul className="mx-4 mb-3 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface-2" aria-label={t("plan.fieldsTitle")}>
          {items.map((x) => {
            const crop = x.cropId ? crops.get(x.cropId) : undefined;
            return (
              <li key={x.id}>
                <Row onOpen={canEditFieldRecord(actor, x.createdBy) ? () => forms.open({ kind: "treatment", treatment: x }) : undefined}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">{x.fieldName}</span>
                    <span className="block text-sm text-muted">{[crop ? cropName(t, crop) : t("plan.noCrop"), fmt.ha(x.areaHa)].join(" · ")}</span>
                    {x.products.length > 0 && <span className="block text-sm text-muted">{x.products.map((p) => `${p.productName} ${fmt.number(p.quantity)} ${t(`unit.${p.unit}`)}`).join(" · ")}</span>}
                  </span>
                </Row>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

/** Treatments, newest first; one saved on several fields is one entry. `showField` for lists that span fields. */
export function TreatmentList({ treatments, crops, showField }: { treatments: TreatmentDto[]; crops: CropDto[]; showField?: boolean }) {
  const cropById = new Map(crops.map((c) => [c.id, c]));
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
      {groupEntries(treatments).map((e) => (e.items.length > 1 ? <GroupEntry key={e.key} items={e.items} crops={cropById} /> : <SingleEntry key={e.key} x={e.items[0]!} crops={cropById} showField={showField} />))}
    </ul>
  );
}

/** A log with the planned treatments apart, soonest first, above the work done. */
export function TreatmentLog({ treatments, crops, showField }: { treatments: TreatmentDto[]; crops: CropDto[]; showField?: boolean }) {
  const t = useT();
  const planned = treatments.filter((x) => x.status === "planned").sort((a, b) => a.date.localeCompare(b.date));
  const done = treatments.filter((x) => x.status === "done");
  if (!planned.length) return <TreatmentList treatments={done} crops={crops} showField={showField} />;
  const heading = "mb-1.5 flex min-h-8 items-center gap-1.5 text-sm font-bold";
  return (
    <div className="grid grid-cols-1 gap-3">
      <section aria-label={t("plan.plannedTitle")}>
        <h4 className={cx(heading, "text-info")}>
          <CalendarClock size={16} aria-hidden />
          {t("plan.plannedTitle")} <span className="font-semibold">({groupEntries(planned).length})</span>
        </h4>
        <TreatmentList treatments={planned} crops={crops} showField={showField} />
      </section>
      {done.length > 0 && (
        <section aria-label={t("plan.doneTitle")}>
          <h4 className={cx(heading, "text-muted")}>{t("plan.doneTitle")}</h4>
          <TreatmentList treatments={done} crops={crops} showField={showField} />
        </section>
      )}
    </div>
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
