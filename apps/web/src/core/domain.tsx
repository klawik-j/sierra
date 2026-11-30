import { AlertTriangle, Ban, CalendarClock, ChevronDown, ChevronsUp, ChevronUp, Circle, CircleCheck, CircleDot, CirclePause, Crown, Equal, HardHat, Shield, type LucideIcon } from "lucide-react";
import { isOpenStatus, type MemberDto, type Priority, type Role, type TicketStatus } from "@sierra/shared";
import { dueState, useFmt } from "./format";
import { useT } from "./i18n";
import { useOrg } from "./org";
import { Avatar, Badge, cx } from "./ui";

// ---- Tickets ---------------------------------------------------------------

export const statusMeta: Record<TicketStatus, { icon: LucideIcon; tone: "neutral" | "info" | "warn" | "primary" | "muted"; dot: string }> = {
  todo: { icon: Circle, tone: "neutral", dot: "bg-line-strong" },
  in_progress: { icon: CircleDot, tone: "info", dot: "bg-info" },
  blocked: { icon: CirclePause, tone: "warn", dot: "bg-warn" },
  done: { icon: CircleCheck, tone: "primary", dot: "bg-primary" },
  cancelled: { icon: Ban, tone: "muted", dot: "bg-surface-3" },
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  const t = useT();
  const meta = statusMeta[status];
  return (
    <Badge tone={meta.tone} icon={<meta.icon size={13} aria-hidden />}>
      {t(`status.${status}`)}
    </Badge>
  );
}

const priorityMeta: Record<Priority, { icon: LucideIcon; className: string }> = {
  low: { icon: ChevronDown, className: "text-muted" },
  normal: { icon: Equal, className: "text-muted" },
  high: { icon: ChevronUp, className: "text-warn" },
  urgent: { icon: ChevronsUp, className: "text-danger" },
};

/** Icon only by default (lists); with `withLabel` for detail views. Normal priority is not worth showing in lists. */
export function PriorityMark({ priority, withLabel }: { priority: Priority; withLabel?: boolean }) {
  const t = useT();
  const meta = priorityMeta[priority];
  const text = t(`priority.${priority}`);
  if (withLabel) {
    return (
      <span className={cx("inline-flex items-center gap-1 text-sm font-semibold", meta.className)}>
        <meta.icon size={16} strokeWidth={2.5} aria-hidden />
        {text}
      </span>
    );
  }
  if (priority === "normal") return null;
  return (
    <span className={cx("inline-flex shrink-0", meta.className)} title={`${t("ticket.priority")}: ${text}`}>
      <meta.icon size={17} strokeWidth={2.75} aria-hidden />
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** Due date chip; red when overdue, amber when today/soon. Closed tickets show the plain date. */
export function DueBadge({ day, status }: { day: string; status?: TicketStatus }) {
  const fmt = useFmt();
  const open = status === undefined || isOpenStatus(status);
  const { state } = dueState(day);
  const tone = !open ? "muted" : state === "overdue" ? "danger" : state === "today" || state === "soon" ? "warn" : "muted";
  return (
    <Badge tone={tone} icon={state === "overdue" && open ? <AlertTriangle size={12} aria-hidden /> : <CalendarClock size={12} aria-hidden />}>
      {open ? fmt.due(day) : fmt.day(day)}
    </Badge>
  );
}

export function AvatarStack({ userIds, max = 3, size = 26 }: { userIds: string[]; max?: number; size?: number }) {
  const { member } = useOrg();
  const people = userIds.map((id) => member(id)).filter((m): m is MemberDto => !!m);
  if (!people.length) return null;
  return (
    <span className="flex shrink-0 items-center -space-x-1.5" aria-label={people.map((p) => p.name).join(", ")}>
      {people.slice(0, max).map((p) => (
        <Avatar key={p.userId} name={p.name} size={size} />
      ))}
      {people.length > max && (
        <span className="inline-flex items-center justify-center rounded-full bg-surface-3 text-[0.625rem] font-bold text-muted ring-2 ring-surface" style={{ width: size, height: size }}>
          +{people.length - max}
        </span>
      )}
    </span>
  );
}

export function CategoryTag({ categoryId }: { categoryId: string | null }) {
  const { category } = useOrg();
  const c = category(categoryId);
  if (!c) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-muted">
      <span className="size-2 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
      <span className="truncate">{c.name}</span>
    </span>
  );
}

// ---- Assets ----------------------------------------------------------------

// ---- People ----------------------------------------------------------------

const roleMeta: Record<Role, { icon: LucideIcon; tone: "primary" | "info" | "neutral" }> = {
  owner: { icon: Crown, tone: "primary" },
  admin: { icon: Shield, tone: "info" },
  employee: { icon: HardHat, tone: "neutral" },
};

export function RoleBadge({ role }: { role: Role }) {
  const t = useT();
  const meta = roleMeta[role];
  return (
    <Badge tone={meta.tone} icon={<meta.icon size={12} aria-hidden />}>
      {t(`role.${role}`)}
    </Badge>
  );
}

// ---- Activity --------------------------------------------------------------

// ---- Leave ------------------------------------------------------------------
