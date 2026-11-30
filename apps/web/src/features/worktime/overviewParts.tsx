import { ClipboardList } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import type { WorkDayDto, WorkTicketTimeDto, WorkTimeDto } from "@sierra/shared";
import { Card } from "../../core/ui";
import { TicketLink } from "../tickets";
import { useFmt } from "../../core/format";

export type Period = "day" | "week" | "month";

/** Lookup helpers over one response. */
export function useIndex(data: WorkTimeDto | undefined) {
  return useMemo(() => {
    const days = new Map<string, WorkDayDto>();
    const tickets = new Map<string, WorkTicketTimeDto[]>();
    for (const d of data?.days ?? []) days.set(`${d.userId}|${d.date}`, d);
    for (const x of data?.ticketTime ?? []) {
      const key = `${x.userId}|${x.date}`;
      tickets.set(key, [...(tickets.get(key) ?? []), x]);
    }
    return {
      day: (userId: string, date: string) => days.get(`${userId}|${date}`),
      tickets: (userId: string, date: string) => tickets.get(`${userId}|${date}`) ?? [],
    };
  }, [data]);
}

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <Card className="p-3.5">
      <p className="text-xs font-bold uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 text-2xl font-extrabold leading-none tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </Card>
  );
}

export function TicketChips({ items }: { items: WorkTicketTimeDto[] }) {
  const fmt = useFmt();
  if (!items.length) return null;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {items.map((x) => (
        <TicketLink
          key={x.ticketId}
          ticketId={x.ticketId}
          onClick={(e) => e.stopPropagation()}
          title={x.ticketTitle}
          className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full bg-info-soft px-2.5 text-xs font-semibold text-info hover:brightness-95"
        >
          <ClipboardList size={12} className="shrink-0" aria-hidden />
          <span className="truncate">
            {x.ticketKey} · {x.ticketTitle}
          </span>
          <span className="shrink-0 tabular-nums">{fmt.minutes(x.minutes)}</span>
        </TicketLink>
      ))}
    </span>
  );
}
