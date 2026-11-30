import { eachDayOfInterval, isWeekend } from "date-fns";
import { Download } from "lucide-react";
import { useMemo } from "react";
import type { MemberDto, WorkDayDto } from "@sierra/shared";
import { AbsenceBadge, absenceMeta } from "./badges";
import { Avatar, Button, cx, PageLoader } from "../../core/ui";
import { useForms } from "../../core/forms";
import { dayStr, todayStr, useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useWorkTime } from "./queries";
import { type Period, useIndex, sum, Stat, TicketChips } from "./overviewParts";

export function Team({ period, from, to, label, onPerson }: { period: Period; from: Date; to: Date; label: string; onPerson: (userId: string) => void }) {
  const t = useT();
  const fmt = useFmt();
  const { locale } = useLocale();
  const { members } = useOrg();
  const forms = useForms();
  const today = todayStr();
  const query = useWorkTime(dayStr(from), dayStr(to));
  const index = useIndex(query.data);
  const data = query.data;

  // Current members, plus anyone else who has hours in this period (e.g. people who have since left).
  const people = useMemo(() => {
    const withHours = new Set((data?.days ?? []).map((d) => d.userId));
    return members.filter((m) => m.active || withHours.has(m.userId)).sort((a, b) => a.name.localeCompare(b.name));
  }, [members, data]);

  if (query.isPending) return <PageLoader />;
  const days = eachDayOfInterval({ start: from, end: to });
  const totalOf = (userId: string) => sum((data?.days ?? []).filter((d) => d.userId === userId).map((d) => d.minutes));
  const leaveOf = (userId: string, kind: string) => (data?.days ?? []).filter((d) => d.userId === userId && d.kind === kind).length;
  const grand = sum((data?.days ?? []).map((d) => d.minutes));
  const onTickets = sum((data?.ticketTime ?? []).map((x) => x.minutes));
  const logged = new Set((data?.days ?? []).map((d) => d.userId)).size;
  const leaveTotal = (kind: string) => (data?.days ?? []).filter((d) => d.kind === kind).length;

  const exportCsv = () => {
    // Polish spreadsheets expect ";" and a decimal comma; English ones "," and a dot.
    const sep = locale === "pl" ? ";" : ",";
    const cell = (value: string | number) => (typeof value === "number" ? fmt.hours(value) : `"${value.replaceAll('"', '""')}"`);
    const rows = [
      [t("worktime.person"), ...days.map((d) => dayStr(d)), t("worktime.totalHours"), t("absence.vacationDays"), t("absence.sickDays")].map((v) => `"${v}"`),
      ...people.map((p) => [
        cell(p.name),
        // Leave is written as a letter code so the sheet still sums the hours.
        ...days.map((d) => { const e = index.day(p.userId, dayStr(d)); return !e ? "" : e.kind === "work" ? cell(e.minutes) : cell(t(`absence.code.${e.kind}`)); }),
        cell(totalOf(p.userId)),
        String(leaveOf(p.userId, "vacation")),
        String(leaveOf(p.userId, "sick")),
      ]),
      [cell(t("worktime.total")), ...days.map((d) => cell(sum(people.map((p) => index.day(p.userId, dayStr(d))?.minutes ?? 0)))), cell(grand), String(leaveTotal("vacation")), String(leaveTotal("sick"))],
    ];
    const blob = new Blob([`\ufeff${rows.map((r) => r.join(sep)).join("\r\n")}\r\n`], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${t("worktime.fileName")}-${dayStr(from)}_${dayStr(to)}.csv`;
    // Some browsers only start a download from a link that is in the page.
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Stat label={t("worktime.stat.total")} value={`${fmt.hours(grand)} h`} hint={grand % 60 ? fmt.minutes(grand) : undefined} />
        <Stat label={t("worktime.stat.people")} value={`${logged} / ${people.length}`} hint={t("worktime.stat.peopleHint")} />
        <Stat label={t("absence.title")} value={t("absence.days", { n: leaveTotal("vacation") + leaveTotal("sick") })} hint={`${t("absence.vacation")}: ${leaveTotal("vacation")} · ${t("absence.sick")}: ${leaveTotal("sick")}`} />
        <Stat label={t("worktime.stat.tickets")} value={onTickets ? fmt.minutes(onTickets) : "0 h"} hint={t("worktime.stat.ticketsHint")} />
      </div>
      {period !== "day" && (
        <div className="mb-3 flex justify-end">
          <Button size="sm" icon={<Download size={16} aria-hidden />} onClick={exportCsv} title={label}>
            {t("worktime.export")}
          </Button>
        </div>
      )}

      {period === "day" ? (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
          {people.map((p) => {
            const date = dayStr(from);
            const entry = index.day(p.userId, date);
            const tickets = index.tickets(p.userId, date);
            return (
              <li key={p.userId}>
                <div role="button" tabIndex={0} onClick={() => forms.open({ kind: "workday", userId: p.userId, date })} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), forms.open({ kind: "workday", userId: p.userId, date }))} className="flex min-h-16 cursor-pointer items-start gap-3 px-3.5 py-3 hover:bg-surface-2 sm:px-4">
                  <Avatar name={p.name} size={36} className="mt-0.5 ring-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.9375rem] font-bold">{p.name}</span>
                    {entry?.note && <span className="block break-words text-sm text-muted">{entry.note}</span>}
                    {!entry && <span className="block text-sm text-muted">{t("worktime.noEntry")}</span>}
                    <TicketChips items={tickets} />
                  </span>
                  {entry && entry.kind !== "work" ? (
                    <span className="shrink-0 self-center">
                      <AbsenceBadge kind={entry.kind} />
                    </span>
                  ) : (
                    <span className="shrink-0 self-center text-xl font-extrabold tabular-nums tracking-tight">{entry ? `${fmt.hours(entry.minutes)} h` : "—"}</span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Grid people={people} days={days} today={today} compact={period === "month"} entryOf={index.day} totalOf={totalOf} leaveOf={leaveOf} grand={grand} onCell={(userId, date) => forms.open({ kind: "workday", userId, date })} onPerson={onPerson} />
      )}
      <p className="mt-3 text-sm text-muted">
        {period !== "day" && (
          <>
            <span className={cx("mr-1 inline-flex h-5 min-w-6 items-center justify-center rounded px-1 text-xs font-bold", absenceMeta.vacation.cell)}>{t("absence.code.vacation")}</span>
            {t("absence.vacation")}
            <span className={cx("ml-3 mr-1 inline-flex h-5 min-w-6 items-center justify-center rounded px-1 text-xs font-bold", absenceMeta.sick.cell)}>{t("absence.code.sick")}</span>
            {t("absence.sick")}
            <span className="mx-2">·</span>
          </>
        )}
        {t("worktime.gridHint")}
      </p>
    </>
  );
}

interface GridProps {
  people: MemberDto[];
  days: Date[];
  today: string;
  /** Month: narrow columns. Week: roomy ones. */
  compact: boolean;
  entryOf: (userId: string, date: string) => WorkDayDto | undefined;
  totalOf: (userId: string) => number;
  leaveOf: (userId: string, kind: string) => number;
  grand: number;
  onCell: (userId: string, date: string) => void;
  onPerson: (userId: string) => void;
}

/** People × days. The name column stays put while the days scroll sideways on narrow screens. */
function Grid({ people, days, today, compact, entryOf, totalOf, leaveOf, grand, onCell, onPerson }: GridProps) {
  const t = useT();
  const fmt = useFmt();
  const sticky = "sticky left-0 z-10 bg-surface";
  const colTone = (d: Date) => (dayStr(d) === today ? "bg-primary-soft" : isWeekend(d) ? "bg-surface-2" : "");
  return (
    <div className="relative overflow-x-auto rounded-card border border-line bg-surface shadow-raise">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={cx(sticky, "px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-muted")}>
              {t("worktime.person")}
            </th>
            {days.map((d) => (
              <th key={dayStr(d)} scope="col" className={cx("px-0.5 py-1.5 text-center font-semibold", compact ? "min-w-9" : "min-w-16", colTone(d), isWeekend(d) && "text-muted")}>
                <span className="block text-[0.6875rem] uppercase leading-none text-muted">{fmt.pattern(d, compact ? "EEEEEE" : "EEE")}</span>
                <span className="block tabular-nums">{d.getDate()}</span>
              </th>
            ))}
            <th scope="col" className="sticky right-0 z-10 border-l border-line bg-surface px-3 py-2 text-right text-xs font-bold uppercase tracking-wide text-muted">
              {t("worktime.total")}
            </th>
          </tr>
        </thead>
        <tbody>
          {people.map((p) => (
            <tr key={p.userId} className="border-b border-line last:border-b-0">
              <th scope="row" className={cx(sticky, "max-w-40 p-0 text-left font-semibold sm:max-w-56")}>
                <button type="button" onClick={() => onPerson(p.userId)} className="flex min-h-12 w-full items-center gap-2.5 px-3 text-left hover:bg-surface-2" title={t("worktime.openPerson", { name: p.name })}>
                  <Avatar name={p.name} size={28} className="ring-0" />
                  <span className={cx("truncate", !p.active && "text-muted")}>{p.name}</span>
                </button>
              </th>
              {days.map((d) => {
                const date = dayStr(d);
                const entry = entryOf(p.userId, date);
                const leave = entry && entry.kind !== "work" ? entry.kind : null;
                const minutes = entry?.kind === "work" ? entry.minutes : 0;
                const future = date > today;
                const what = leave ? t(`absence.${leave}`) : minutes ? fmt.minutes(minutes) : t("worktime.noEntry");
                return (
                  <td key={date} className={cx("p-0 text-center", colTone(d))}>
                    <button
                      type="button"
                      onClick={() => onCell(p.userId, date)}
                      aria-label={`${p.name}, ${fmt.day(date)}: ${what}`}
                      title={leave ? what : undefined}
                      className={cx("flex min-h-12 w-full items-center justify-center tabular-nums hover:bg-primary-soft", minutes ? "font-bold" : "text-line-strong")}
                    >
                      {leave ? <span className={cx("inline-flex h-7 min-w-7 items-center justify-center rounded px-1 text-xs font-bold", absenceMeta[leave].cell)}>{t(`absence.code.${leave}`)}</span> : minutes ? fmt.hours(minutes) : future ? "" : "·"}
                    </button>
                  </td>
                );
              })}
              <td className="sticky right-0 z-10 border-l border-line bg-surface px-3 text-right tabular-nums">
                <span className="block text-base font-extrabold">{fmt.hours(totalOf(p.userId))}</span>
                {(leaveOf(p.userId, "vacation") > 0 || leaveOf(p.userId, "sick") > 0) && (
                  <span className="block whitespace-nowrap text-xs font-semibold text-muted">
                    {[leaveOf(p.userId, "vacation") && `${t("absence.code.vacation")} ${leaveOf(p.userId, "vacation")}`, leaveOf(p.userId, "sick") && `${t("absence.code.sick")} ${leaveOf(p.userId, "sick")}`].filter(Boolean).join(" · ")}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-line bg-surface-2">
            <th scope="row" className="sticky left-0 z-10 bg-surface-2 px-3 py-2.5 text-left text-xs font-bold uppercase tracking-wide text-muted">
              {t("worktime.total")}
            </th>
            {days.map((d) => {
              const minutes = sum(people.map((p) => entryOf(p.userId, dayStr(d))?.minutes ?? 0));
              return (
                <td key={dayStr(d)} className="px-0.5 text-center font-semibold tabular-nums text-muted">
                  {minutes ? fmt.hours(minutes) : ""}
                </td>
              );
            })}
            <td className="sticky right-0 z-10 border-l border-line bg-surface-2 px-3 text-right text-base font-extrabold tabular-nums">{fmt.hours(grand)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
