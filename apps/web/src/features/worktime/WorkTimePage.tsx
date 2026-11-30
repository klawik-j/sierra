import { addDays, addMonths, addWeeks, endOfMonth, endOfWeek, parseISO, startOfMonth, startOfWeek } from "date-fns";
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, TreePalm } from "lucide-react";
import { useSearchParams } from "react-router";
import { RoleBadge } from "../team";
import { Avatar, Button, Card, IconButton, PageHeader, Section, Segmented } from "../../core/ui";
import { AwayList, useAway } from "./AwayList";
import { useForms } from "../../core/forms";
import { shiftDay } from "./absences";
import { dayStr, todayStr, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import type { Period } from "./overviewParts";
import { PersonMonth } from "./PersonMonth";
import { Team } from "./TeamOverview";

type Tab = "team" | "mine";

const weekOptions = { weekStartsOn: 1 } as const;

function rangeOf(period: Period, anchor: Date) {
  if (period === "day") return { from: anchor, to: anchor };
  if (period === "week") return { from: startOfWeek(anchor, weekOptions), to: endOfWeek(anchor, weekOptions) };
  return { from: startOfMonth(anchor), to: endOfMonth(anchor) };
}

const shift = (period: Period, anchor: Date, by: number) => (period === "day" ? addDays(anchor, by) : period === "week" ? addWeeks(anchor, by) : addMonths(anchor, by));

export function WorkTimePage() {
  const t = useT();
  const fmt = useFmt();
  const { can, user, member } = useOrg();
  const forms = useForms();
  const [params, setParams] = useSearchParams();
  const manage = can("worktime.manage");

  const tab: Tab = manage && params.get("tab") !== "mine" ? "team" : "mine";
  const drill = manage && tab === "team" ? params.get("user") : null;
  const personId = tab === "mine" ? user.id : drill;
  // One person is always shown month by month; the team can be viewed by day, week or month.
  const period: Period = personId ? "month" : ((params.get("period") as Period | null) ?? "week");
  const anchor = parseISO(params.get("date") ?? todayStr());
  const { from, to } = rangeOf(period, anchor);
  const today = todayStr();

  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const go = (date: Date) => set({ date: dayStr(date) === today ? null : dayStr(date) });

  const label =
    period === "day"
      ? fmt.pattern(anchor, "EEEE, d MMMM yyyy")
      : period === "month"
        ? fmt.pattern(anchor, "LLLL yyyy")
        : `${fmt.pattern(from, from.getMonth() === to.getMonth() ? "d" : "d MMM")} – ${fmt.pattern(to, "d MMM yyyy")}`;
  const isCurrent = dayStr(from) <= today && today <= dayStr(to);
  const person = member(personId);

  return (
    <>
      <PageHeader
        title={t("nav.worktime")}
        subtitle={t(manage ? "worktime.subtitleManager" : "worktime.subtitle")}
        actions={
          <>
            <Button icon={<TreePalm size={18} aria-hidden />} onClick={() => forms.open({ kind: "workday", userId: personId ?? undefined, dayKind: "vacation" })}>
              {t("absence.report")}
            </Button>
            <Button variant="primary" icon={<Plus size={19} strokeWidth={2.5} aria-hidden />} onClick={() => forms.open({ kind: "workday", userId: personId ?? undefined })}>
              {t("worktime.log")}
            </Button>
          </>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-2.5">
        {manage && !drill && (
          <Segmented<Tab>
            label={t("worktime.view")}
            value={tab}
            onChange={(v) => set({ tab: v === "team" ? null : v, user: null })}
            options={[
              { value: "team", label: t("worktime.tab.team") },
              { value: "mine", label: t("worktime.tab.mine") },
            ]}
            className="justify-self-start"
          />
        )}
        {drill && (
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" icon={<ArrowLeft size={17} aria-hidden />} onClick={() => set({ user: null })}>
              {t("worktime.tab.team")}
            </Button>
            {person && (
              <span className="flex min-w-0 items-center gap-2.5">
                <Avatar name={person.name} size={32} className="ring-0" />
                <span className="truncate text-base font-bold">{person.name}</span>
                <RoleBadge role={person.role} />
              </span>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {!personId && (
            <Segmented<Period>
              label={t("worktime.period")}
              value={period}
              onChange={(v) => set({ period: v === "week" ? null : v })}
              options={[
                { value: "day", label: t("worktime.period.day") },
                { value: "week", label: t("worktime.period.week") },
                { value: "month", label: t("worktime.period.month") },
              ]}
            />
          )}
          <div className="flex items-center gap-1">
            <IconButton label={t("worktime.prev")} className="border border-line bg-surface shadow-raise" onClick={() => go(shift(period, anchor, -1))}>
              <ChevronLeft size={20} aria-hidden />
            </IconButton>
            <IconButton label={t("worktime.next")} className="border border-line bg-surface shadow-raise" disabled={dayStr(from) > shiftDay(today, 365)} onClick={() => go(shift(period, anchor, 1))}>
              <ChevronRight size={20} aria-hidden />
            </IconButton>
          </div>
          <p className="min-w-0 flex-1 truncate px-1 text-base font-bold first-letter:uppercase" aria-live="polite">
            {label}
          </p>
          {!isCurrent && (
            <Button size="sm" onClick={() => set({ date: null })}>
              {t("due.today")}
            </Button>
          )}
        </div>
      </div>

      {personId ? <PersonMonth userId={personId} from={from} to={to} /> : <Team period={period} from={from} to={to} label={label} onPerson={(id) => set({ user: id, period: null })} />}
      <Away />
    </>
  );
}

/** Upcoming leave across the team — the part of this screen everyone sees. */
function Away() {
  const t = useT();
  const periods = useAway(90);
  if (!periods) return null;
  return (
    <Section title={t("absence.team")} count={periods.length || undefined} className="mt-8 max-w-3xl">
      {periods.length ? <AwayList periods={periods} /> : <Card className="px-4 py-4 text-sm text-muted">{t("absence.teamNone")}</Card>}
      <p className="mt-2 text-sm text-muted">{t("absence.teamHint")}</p>
    </Section>
  );
}
