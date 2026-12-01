import { ArrowLeft, Check, ChevronDown, CirclePause, FileText, Hand, History, MessageSquare, Pencil, Play, RotateCcw, Trash2, X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { Link } from "react-router";
import { canEditTicket, canWorkOnTicket, isOpenStatus, ticketStatuses, type MemberDto, type TicketDetailDto, type TicketStatus } from "@sierra/shared";
import { ContactButtons, ContactIcons } from "../../core/ContactActions";
import { CategoryTag, DueBadge, PriorityMark, statusMeta } from "./badges";
import { activityText } from "../notifications";
import { assetIcon, useAssets } from "../assets";
import { AddFileButton, BeforeAfter, DocumentList } from "../files";
import { TicketTreatments } from "../fieldwork";
import { Avatar, Badge, Button, cx, EmptyState, IconButton, optionClass, PageLoader, useConfirm, useFocusTrap, useLayer } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useTicket } from "./queries";
import { useContacts } from "../contacts";
import { useForms } from "../../core/forms";
import { Block } from "./TicketBlock";
import { Checklist } from "./TicketChecklist";
import { TimeLogs } from "./TicketTimeLogs";
import { Comments } from "./TicketComments";

/** Side panel on desktop, full screen on phones. Driven by `?t=<id>` so it works on top of any screen. */
export function TicketDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT();
  const query = useTicket(id);
  useLayer(true, onClose);
  const ref = useFocusTrap<HTMLDivElement>(true);
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 hidden animate-fade-in bg-scrim lg:block" onClick={onClose} aria-hidden />
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={query.data ? `${query.data.key} ${query.data.title}` : t("ticket.one")} className="relative flex h-full w-full animate-drawer-in flex-col bg-bg shadow-pop outline-none lg:w-[46rem] lg:max-w-[calc(100vw-4rem)] lg:border-l lg:border-line">
        {query.data ? (
          <TicketView ticket={query.data} onClose={onClose} />
        ) : (
          <>
            <div className="flex items-center px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
              <IconButton label={t("common.back")} onClick={onClose}>
                <ArrowLeft size={22} aria-hidden />
              </IconButton>
            </div>
            {query.isError ? <div className="p-5"><EmptyState title={t("ticket.notFound")} text={t("ticket.notFoundText")} /></div> : <PageLoader />}
          </>
        )}
      </div>
    </div>
  );
}

function TicketView({ ticket, onClose }: { ticket: TicketDetailDto; onClose: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const { actor, can, member, user } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const forms = useForms();
  const assets = useAssets();
  const contacts = useContacts();
  const composer = useRef<HTMLTextAreaElement>(null);

  const canWork = canWorkOnTicket(actor, ticket);
  const canEdit = canEditTicket(actor, ticket);
  const open = isOpenStatus(ticket.status);
  const mine = ticket.assigneeIds.includes(user.id);
  const ref = { id: ticket.id };
  const owner = { ownerType: "ticket" as const, ownerId: ticket.id };

  const setStatus = (status: TicketStatus) => act(() => orgApi.patch("/tickets/:id", ref, { status }));
  const take = () => act(() => orgApi.patch("/tickets/:id", ref, { assigneeIds: [...ticket.assigneeIds, user.id] }), t("ticket.taken"));
  const remove = async () => {
    if (!(await confirm({ title: t("ticket.deleteTitle"), message: `${ticket.key} ${ticket.title}`, confirmLabel: t("common.delete"), danger: true }))) return;
    if (await act(() => orgApi.del("/tickets/:id", ref), t("ticket.deleted"))) onClose();
  };

  // The one obvious next step for the current status.
  const next: { status: TicketStatus; label: string; icon: ReactNode } =
    ticket.status === "todo"
      ? { status: "in_progress", label: t("ticket.action.start"), icon: <Play size={18} aria-hidden /> }
      : ticket.status === "in_progress"
        ? { status: "done", label: t("ticket.action.done"), icon: <Check size={18} strokeWidth={3} aria-hidden /> }
        : ticket.status === "blocked"
          ? { status: "in_progress", label: t("ticket.action.resume"), icon: <Play size={18} aria-hidden /> }
          : { status: "todo", label: t("ticket.action.reopen"), icon: <RotateCcw size={18} aria-hidden /> };

  const linkedAssets = (assets.data ?? []).filter((a) => ticket.assetIds.includes(a.id));
  const linkedContacts = (contacts.data ?? []).filter((c) => ticket.contactIds.includes(c.id));
  const docs = ticket.files.filter((f) => !f.isImage);
  const reporter = member(ticket.reporterId);
  const StatusIcon = statusMeta[ticket.status].icon;
  const tone = { neutral: "bg-surface-3 text-fg", info: "bg-info-soft text-info", warn: "bg-warn-soft text-warn", primary: "bg-primary-soft text-primary-ink", muted: "bg-surface-2 text-muted" }[statusMeta[ticket.status].tone];

  return (
    <>
      <header className="flex shrink-0 items-center gap-1 border-b border-line bg-surface px-2 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top))]">
        <IconButton label={t("common.back")} onClick={onClose}>
          <ArrowLeft size={22} aria-hidden className="lg:hidden" />
          <X size={22} aria-hidden className="hidden lg:block" />
        </IconButton>
        <span className="min-w-0 flex-1 truncate text-sm font-bold tabular-nums text-muted">{ticket.key}</span>
        {canEdit && (
          <Button size="sm" variant="ghost" icon={<Pencil size={16} aria-hidden />} onClick={() => forms.open({ kind: "ticket", ticket })}>
            {t("common.edit")}
          </Button>
        )}
        {can("tickets.delete") && (
          <IconButton label={t("common.delete")} onClick={remove}>
            <Trash2 size={19} aria-hidden />
          </IconButton>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="grid grid-cols-1 gap-6 px-4 py-5 sm:px-6">
          <div>
            <h2 className={cx("text-xl font-extrabold leading-snug tracking-tight sm:text-2xl", ticket.status === "cancelled" && "text-muted line-through")}>{ticket.title}</h2>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              {canWork ? (
                <span className={cx("relative inline-flex h-8 items-center gap-1.5 rounded-full pl-2.5 pr-2 text-sm font-bold", tone)}>
                  <StatusIcon size={15} aria-hidden />
                  {t(`status.${ticket.status}`)}
                  <ChevronDown size={15} aria-hidden />
                  <select aria-label={t("ticket.status")} value={ticket.status} onChange={(e) => setStatus(e.target.value as TicketStatus)} className={cx("absolute inset-0 cursor-pointer bg-surface text-base font-normal text-fg opacity-0", optionClass)}>
                    {ticketStatuses.map((s) => (
                      <option key={s} value={s}>
                        {t(`status.${s}`)}
                      </option>
                    ))}
                  </select>
                </span>
              ) : (
                <span className={cx("inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-sm font-bold", tone)}>
                  <StatusIcon size={15} aria-hidden />
                  {t(`status.${ticket.status}`)}
                </span>
              )}
              <PriorityMark priority={ticket.priority} withLabel />
              {ticket.dueDate && <DueBadge day={ticket.dueDate} status={ticket.status} />}
              <CategoryTag categoryId={ticket.categoryId} />
              {ticket.labels.map((l) => (
                <Badge key={l} tone="muted">
                  #{l}
                </Badge>
              ))}
            </div>
          </div>

          {ticket.description && <p className="whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed">{ticket.description}</p>}

          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-2">
            <Meta label={t("ticket.assignees")}>
              {ticket.assigneeIds.length ? (
                <ul className="grid grid-cols-1 gap-1">
                  {ticket.assigneeIds.map((uid) => {
                    const m = member(uid);
                    return m ? <Person key={uid} m={m} subject={`${ticket.key} ${ticket.title}`} self={uid === user.id} /> : null;
                  })}
                </ul>
              ) : (
                <span className="text-sm text-muted">{t("ticket.unassigned")}</span>
              )}
              {!mine && open && (
                <Button size="sm" variant="soft" className="mt-2" icon={<Hand size={16} aria-hidden />} onClick={take}>
                  {t("ticket.take")}
                </Button>
              )}
            </Meta>
            <Meta label={t("ticket.time")}>
              <TimeSummary ticket={ticket} />
              <p className="mt-2 text-xs text-muted">
                {t("ticket.reportedBy", { name: reporter?.name ?? "—" })} · {fmt.dateTime(ticket.createdAt)}
              </p>
            </Meta>
          </div>

          {(linkedAssets.length > 0 || linkedContacts.length > 0) && (
            <div className="grid grid-cols-1 gap-4">
              {linkedAssets.length > 0 && (
                <Block title={t("ticket.assets")}>
                  <div className="flex flex-wrap gap-2">
                    {linkedAssets.map((a) => {
                      const Icon = assetIcon(a);
                      return (
                        <Link key={a.id} to={`/assets/${a.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-control border border-line bg-surface px-3 text-sm font-semibold shadow-raise hover:border-primary">
                          <Icon size={17} className="text-primary-ink" aria-hidden />
                          {a.name}
                        </Link>
                      );
                    })}
                  </div>
                </Block>
              )}
              {linkedContacts.length > 0 && (
                <Block title={t("ticket.contacts")}>
                  <ul className="grid grid-cols-1 gap-2">
                    {linkedContacts.map((c) => (
                      <li key={c.id} className="rounded-card border border-line bg-surface p-3 shadow-raise">
                        <p className="text-[0.9375rem] font-bold">{c.name}</p>
                        <p className="text-sm text-muted">{[c.company, t(`contactCat.${c.category}`)].filter(Boolean).join(" · ")}</p>
                        <ContactButtons who={c} subject={`${ticket.key} ${ticket.title}`} className="mt-2.5" />
                      </li>
                    ))}
                  </ul>
                </Block>
              )}
            </div>
          )}

          <TicketTreatments ticket={ticket} />

          <Checklist ticket={ticket} canWork={canWork} />

          <Block
            title={t("photos.title")}
            actions={canWork && <AddFileButton owner={owner} tag="document" accept="application/pdf" label={t("photos.addDocument")} icon={<FileText size={16} aria-hidden />} />}
          >
            <BeforeAfter files={ticket.files} owner={owner} canEdit={canWork} />
            {docs.length > 0 && (
              <div className="mt-2.5">
                <DocumentList files={docs} canEdit={canWork} />
              </div>
            )}
          </Block>

          <TimeLogs ticket={ticket} canWork={canWork} />
          <Comments ticket={ticket} composer={composer} />

          <details className="group">
            <summary className="flex min-h-10 list-none items-center gap-2 text-sm font-bold uppercase tracking-wide text-muted [&::-webkit-details-marker]:hidden">
              <History size={16} aria-hidden />
              {t("ticket.history")}
              <ChevronDown size={16} className="transition-transform duration-150 group-open:rotate-180" aria-hidden />
            </summary>
            <ol className="mt-1 grid grid-cols-1 gap-2.5 border-l-2 border-line pl-4">
              {ticket.activity.map((a) => (
                <li key={a.id} className="text-sm">
                  <span className="font-semibold">{member(a.actorId)?.name ?? "—"}</span>{" "}
                  <span className="text-muted">{activityText(t, a, (uid) => member(uid)?.name ?? "—", fmt.day, fmt.minutes)}</span>
                  <span className="block text-xs text-muted">{fmt.dateTime(a.createdAt)}</span>
                </li>
              ))}
            </ol>
          </details>
        </div>
      </div>

      <footer className="flex shrink-0 items-center gap-2 border-t border-line bg-surface px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-6">
        {canWork && (
          <Button variant={open ? "primary" : "secondary"} icon={next.icon} onClick={() => setStatus(next.status)} className="min-w-0 flex-1 sm:flex-none">
            <span className="truncate">{next.label}</span>
          </Button>
        )}
        {canWork && ticket.status === "in_progress" && (
          <Button icon={<CirclePause size={18} aria-hidden />} onClick={() => setStatus("blocked")} aria-label={t("ticket.action.block")} title={t("ticket.action.block")}>
            <span className="hidden sm:inline">{t("ticket.action.block")}</span>
          </Button>
        )}
        {canWork && open && <AddFileButton owner={owner} tag={ticket.status === "todo" ? "before" : "after"} label={t(ticket.status === "todo" ? "photos.add.before" : "photos.add.after")} />}
        <Button
          variant="ghost"
          icon={<MessageSquare size={18} aria-hidden />}
          className="ml-auto"
          onClick={() => {
            composer.current?.scrollIntoView({ block: "center", behavior: "smooth" });
            composer.current?.focus({ preventScroll: true });
          }}
          aria-label={t("ticket.comment")}
        >
          <span className="hidden sm:inline">{t("ticket.comment")}</span>
          {ticket.commentCount > 0 && <span className="text-sm text-muted">{ticket.commentCount}</span>}
        </Button>
      </footer>
    </>
  );
}

function Meta({ label: text, children }: { label: string; children: ReactNode }) {
  return (
    <div className="bg-surface p-3.5">
      <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted">{text}</p>
      {children}
    </div>
  );
}

function Person({ m, subject, self }: { m: MemberDto; subject: string; self: boolean }) {
  const t = useT();
  return (
    <li className="flex min-h-10 items-center gap-2">
      <Avatar name={m.name} size={30} />
      <span className="min-w-0 flex-1 truncate text-[0.9375rem] font-semibold">
        {m.name}
        {self && <span className="font-normal text-muted"> ({t("common.you")})</span>}
      </span>
      {!self && <ContactIcons who={{ phone: m.phone, email: m.email }} subject={subject} name={m.name} />}
    </li>
  );
}

function TimeSummary({ ticket }: { ticket: TicketDetailDto }) {
  const t = useT();
  const fmt = useFmt();
  const { estimateMinutes: estimate, spentMinutes: spent } = ticket;
  const over = estimate !== null && spent > estimate;
  return (
    <div>
      <p className="flex items-baseline gap-1.5">
        <span className={cx("text-lg font-extrabold tabular-nums", over && "text-danger")}>{spent ? fmt.minutes(spent) : "0 h"}</span>
        <span className="text-sm text-muted">{estimate !== null ? t("ticket.ofEstimate", { time: fmt.minutes(estimate) }) : t("ticket.spent")}</span>
      </p>
      {estimate !== null && estimate > 0 && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuemin={0} aria-valuemax={estimate} aria-valuenow={Math.min(spent, estimate)}>
          <div className={cx("h-full rounded-full", over ? "bg-danger" : "bg-primary")} style={{ width: `${Math.min(100, (spent / estimate) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}
