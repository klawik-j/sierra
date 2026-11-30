import { eachDayOfInterval, isWeekend } from "date-fns";
import { Clock, Lock, Pencil } from "lucide-react";
import { canEditWorkDay } from "@sierra/shared";
import { AbsenceBadge } from "./badges";
import { cx, EmptyState, PageLoader } from "../../core/ui";
import { useForms } from "../../core/forms";
import { dayStr, todayStr, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useWorkTime } from "./queries";
import { useIndex, sum, Stat, TicketChips } from "./overviewParts";

export function PersonMonth({ userId, from, to }: { userId: string; from: Date; to: Date }) {
  const t = useT();
  const fmt = useFmt();
  const { actor, member } = useOrg();
  const forms = useForms();
  const today = todayStr();
  const query = useWorkTime(dayStr(from), dayStr(to), userId);
  const index = useIndex(query.data);
  // Leave is counted per calendar year (vacation entitlement).
  const yearNo = from.getFullYear();
  const year = useWorkTime(`${yearNo}-01-01`, `${yearNo}-12-31`, userId);
  if (query.isPending) return <PageLoader />;

  const mine = (query.data?.days ?? []).filter((d) => d.userId === userId);
  const worked = mine.filter((d) => d.kind === "work");
  const total = sum(worked.map((d) => d.minutes));
  const onTickets = sum((query.data?.ticketTime ?? []).filter((x) => x.userId === userId).map((x) => x.minutes));
  const leaveDays = (kind: string, list = mine) => list.filter((d) => d.kind === kind).length;
  const yearDays = (year.data?.days ?? []).filter((d) => d.userId === userId);
  // Newest first. Past days are all listed; future days only when leave is planned on them.
  const days = eachDayOfInterval({ start: from, end: to })
    .filter((d) => dayStr(d) <= today || index.day(userId, dayStr(d)))
    .reverse();

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
        <Stat label={t("worktime.stat.month")} value={`${fmt.hours(total)} h`} hint={total % 60 ? fmt.minutes(total) : undefined} />
        <Stat label={t("worktime.stat.days")} value={worked.length} hint={worked.length ? t("worktime.stat.averageHint", { hours: fmt.hours(total / worked.length) }) : undefined} />
        <Stat label={t("absence.vacation")} value={t("absence.days", { n: leaveDays("vacation") })} hint={year.data ? t("absence.inYear", { year: yearNo, n: leaveDays("vacation", yearDays) }) : undefined} />
        <Stat label={t("absence.sick")} value={t("absence.days", { n: leaveDays("sick") })} hint={year.data ? t("absence.inYear", { year: yearNo, n: leaveDays("sick", yearDays) }) : undefined} />
        <Stat label={t("worktime.stat.tickets")} value={onTickets ? fmt.minutes(onTickets) : "0 h"} hint={t("worktime.stat.ticketsHint")} />
      </div>

      {days.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
          {days.map((d) => {
            const date = dayStr(d);
            const entry = index.day(userId, date);
            const tickets = index.tickets(userId, date);
            const editable = canEditWorkDay(actor, userId, date, today);
            const weekend = isWeekend(d);
            const leave = entry && entry.kind !== "work" ? entry.kind : null;
            const corrected = entry?.updatedBy && entry.updatedBy !== userId ? member(entry.updatedBy)?.name : null;
            return (
              <li key={date} className={cx(weekend && !entry && "bg-surface-2/60")}>
                <div role="button" tabIndex={0} onClick={() => forms.open({ kind: "workday", userId, date })} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), forms.open({ kind: "workday", userId, date }))} className="flex min-h-16 cursor-pointer items-start gap-3 px-3.5 py-2.5 hover:bg-surface-2 sm:px-4">
                  <span className={cx("flex w-11 shrink-0 flex-col items-center rounded-control py-1", date === today ? "bg-primary text-on-primary" : "bg-surface-3 text-fg", weekend && date !== today && "text-muted")}>
                    <span className="text-[0.6875rem] font-bold uppercase leading-none">{fmt.pattern(d, "EEEEEE")}</span>
                    <span className="text-lg font-extrabold leading-tight tabular-nums">{d.getDate()}</span>
                  </span>
                  <span className="min-w-0 flex-1 self-center">
                    {leave && date > today && <span className="mb-0.5 block text-xs font-bold uppercase tracking-wide text-muted">{t("absence.planned")}</span>}
                    {entry?.note && <span className="block break-words text-[0.9375rem]">{entry.note}</span>}
                    {!entry && !tickets.length && <span className="block text-sm text-muted">{t(weekend ? "worktime.dayOff" : "worktime.noEntry")}</span>}
                    {!entry && tickets.length > 0 && <span className="block text-sm font-semibold text-warn">{t("worktime.ticketsButNoHours")}</span>}
                    <TicketChips items={tickets} />
                    {corrected && <span className="mt-1 block text-xs text-muted">{t("worktime.correctedByShort", { name: corrected })}</span>}
                  </span>
                  <span className="flex shrink-0 items-center gap-2 self-center">
                    {leave ? <AbsenceBadge kind={leave} /> : entry ? <span className="text-xl font-extrabold tabular-nums tracking-tight">{fmt.hours(entry.minutes)} h</span> : editable && <span className="rounded-full bg-primary-soft px-3 py-1.5 text-sm font-bold text-primary-ink">{t("common.add")}</span>}
                    {!editable ? <Lock size={16} className="text-muted" aria-label={t("worktime.locked")} /> : entry && <Pencil size={15} className="text-muted" aria-hidden />}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={<Clock size={24} aria-hidden />} title={t("worktime.empty")} />
      )}
    </>
  );
}
