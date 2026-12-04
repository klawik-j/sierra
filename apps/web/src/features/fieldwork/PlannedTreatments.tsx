import { ArrowRight, CalendarClock } from "lucide-react";
import { Link } from "react-router";
import { Badge, Section } from "../../core/ui";
import { todayStr, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { treatmentIcons } from "./labels";
import { entryTotals, groupEntries } from "./plan";
import { useTreatments } from "./queries";

/** The dashboard's planned field work: how many, the next few, the late ones marked; nothing when there is none. */
export function PlannedTreatments() {
  const t = useT();
  const fmt = useFmt();
  const planned = useTreatments({ status: "planned" }).data ?? [];
  if (!planned.length) return null;
  const entries = groupEntries([...planned].sort((a, b) => a.date.localeCompare(b.date)));
  const today = todayStr();
  return (
    <Section
      title={t("plan.dashTitle")}
      count={entries.length}
      actions={
        <Link to="/crops?view=treatments" className="inline-flex min-h-9 items-center gap-1 text-sm font-bold text-primary-ink hover:underline max-lg:min-h-tap">
          {t("common.all")} <ArrowRight size={15} aria-hidden />
        </Link>
      }
    >
      <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
        {entries.slice(0, 5).map((e) => {
          const first = e.items[0]!;
          const Icon = treatmentIcons[first.kind];
          const totals = entryTotals(e.items);
          const late = first.date < today;
          return (
            <li key={e.key}>
              <Link to={`/crops?season=${first.season}&view=treatments`} className="flex min-h-tap items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-info-soft text-info">
                  <Icon size={18} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{e.items.length > 1 ? t("plan.groupTitle", { kind: t(`treatmentKind.${first.kind}`), n: totals.fields, area: fmt.ha(totals.areaHa) }) : `${t(`treatmentKind.${first.kind}`)} · ${first.fieldName}`}</span>
                  <span className="block text-sm text-muted">{fmt.day(first.date)}</span>
                </span>
                {late ? (
                  <Badge tone="danger" icon={<CalendarClock size={12} aria-hidden />}>
                    {t("plan.overdue")}
                  </Badge>
                ) : first.date === today ? (
                  <Badge tone="info">{t("due.today")}</Badge>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
