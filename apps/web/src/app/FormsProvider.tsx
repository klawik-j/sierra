import { ClipboardList, Clock, Contact, SprayCan, StickyNote, TreePalm } from "lucide-react";
import { Fragment, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { AssetForm, BuildingsIcon, FieldsIcon, MachinesIcon } from "../features/assets";
import { Modal } from "../core/ui";
import { useT } from "../core/i18n";
import { useOrg } from "../core/org";
import { ContactForm } from "../features/contacts";
import { CompleteTreatment, CropForm, TreatmentForm, YieldForm } from "../features/fieldwork";
import { ProductForm } from "../features/products";
import { CostForm, PurchaseForm, RevenueForm } from "../features/economics";
import { StockEntryForm, StockMinimumForm } from "../features/stock";
import { NoteForm } from "../features/notes";
import { TicketForm } from "../features/tickets";
import { WorkDayForm } from "../features/worktime";
import { FormsContext, type FormRequest } from "../core/forms";

/** One place that owns every create/edit dialog, so any screen can open them. */
export function FormsProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<FormRequest | null>(null);
  // A form opened from another one (a copy of a treatment) starts afresh instead of keeping the first one's state.
  const opened = useRef(0);
  const [key, setKey] = useState(0);
  const open = useCallback((r: FormRequest) => {
    setKey(++opened.current);
    setRequest(r);
  }, []);
  const close = useCallback(() => setRequest(null), []);
  const value = useMemo(() => ({ open }), [open]);
  return (
    <FormsContext.Provider value={value}>
      {children}
      <Fragment key={key}>
      {request?.kind === "ticket" && <TicketForm ticket={request.ticket} preset={request.preset} onClose={close} />}
      {request?.kind === "note" && <NoteForm note={request.note} preset={request.preset} onClose={close} />}
      {request?.kind === "asset" && <AssetForm asset={request.asset} kind={request.assetKind} onClose={close} />}
      {request?.kind === "contact" && <ContactForm contact={request.contact} onClose={close} />}
      {request?.kind === "workday" && <WorkDayForm userId={request.userId} date={request.date} dayKind={request.dayKind} onClose={close} />}
      {request?.kind === "crop" && <CropForm crop={request.crop} preset={request.preset} onClose={close} />}
      {request?.kind === "treatment" && <TreatmentForm treatment={request.treatment} group={request.group} preset={request.preset} onClose={close} />}
      {request?.kind === "treatmentDone" && <CompleteTreatment items={request.items} date={request.date} performedBy={request.performedBy} onClose={close} />}
      {request?.kind === "yield" && <YieldForm record={request.record} preset={request.preset} onClose={close} />}
      {request?.kind === "product" && <ProductForm product={request.product} onClose={close} />}
      {request?.kind === "purchase" && <PurchaseForm purchase={request.purchase} productId={request.productId} onClose={close} />}
      {request?.kind === "stockEntry" && <StockEntryForm productId={request.productId} entry={request.entry} kind={request.entryKind} onClose={close} />}
      {request?.kind === "stockMinimum" && <StockMinimumForm productId={request.productId} onClose={close} />}
      {request?.kind === "cost" && <CostForm cost={request.cost} preset={request.preset} onClose={close} />}
      {request?.kind === "revenue" && <RevenueForm revenue={request.revenue} preset={request.preset} onClose={close} />}
      {request?.kind === "quick" && <QuickAdd onClose={close} onPick={open} />}
      </Fragment>
    </FormsContext.Provider>
  );
}

function QuickAdd({ onClose, onPick }: { onClose: () => void; onPick: (r: FormRequest) => void }) {
  const t = useT();
  const { can } = useOrg();
  const options = [
    can("tickets.create") && { icon: ClipboardList, label: t("quick.ticket"), hint: t("quick.ticketHint"), request: { kind: "ticket" } as FormRequest },
    can("fieldwork.record") && { icon: SprayCan, label: t("quick.treatment"), hint: t("quick.treatmentHint"), request: { kind: "treatment" } as FormRequest },
    { icon: Clock, label: t("quick.hours"), hint: t("quick.hoursHint"), request: { kind: "workday" } as FormRequest },
    { icon: TreePalm, label: t("quick.absence"), hint: t("quick.absenceHint"), request: { kind: "workday", dayKind: "vacation" } as FormRequest },
    { icon: StickyNote, label: t("quick.note"), hint: t("quick.noteHint"), request: { kind: "note" } as FormRequest },
    can("assets.manage") && { icon: MachinesIcon, label: t("quick.machine"), hint: t("quick.machineHint"), request: { kind: "asset", assetKind: "machine" } as FormRequest },
    can("assets.manage") && { icon: BuildingsIcon, label: t("quick.building"), hint: t("quick.buildingHint"), request: { kind: "asset", assetKind: "building" } as FormRequest },
    can("assets.manage") && { icon: FieldsIcon, label: t("quick.field"), hint: t("quick.fieldHint"), request: { kind: "asset", assetKind: "field" } as FormRequest },
    can("contacts.manage") && { icon: Contact, label: t("quick.contact"), hint: t("quick.contactHint"), request: { kind: "contact" } as FormRequest },
  ].filter((o) => !!o);
  return (
    <Modal open onClose={onClose} title={t("quick.title")}>
      <ul className="-mx-1 grid grid-cols-1 gap-1.5 pb-1">
        {options.map((o) => (
          <li key={o.label}>
            <button type="button" onClick={() => onPick(o.request)} className="flex min-h-16 w-full items-center gap-3.5 rounded-card border border-line bg-surface px-3.5 py-2.5 text-left shadow-raise transition-colors duration-150 hover:border-primary hover:bg-primary-soft">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary-ink">
                <o.icon size={22} aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-base font-bold">{o.label}</span>
                <span className="block text-sm text-muted">{o.hint}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
