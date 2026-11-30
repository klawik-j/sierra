import { Clock, Plus, X } from "lucide-react";
import { useState } from "react";
import type { TicketDetailDto } from "@sierra/shared";
import { Button, IconButton, Input } from "../../core/ui";
import { parseHours, todayStr, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { Block } from "./TicketBlock";

export function TimeLogs({ ticket, canWork }: { ticket: TicketDetailDto; canWork: boolean }) {
  const t = useT();
  const fmt = useFmt();
  const { member, user, can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const [adding, setAdding] = useState(false);
  const [hours, setHours] = useState("");
  const [date, setDate] = useState(todayStr());
  const [note, setNote] = useState("");
  if (!ticket.timeLogs.length && !canWork) return null;
  const minutes = parseHours(hours);
  const save = async () => {
    if (!minutes) return;
    if (await act(() => orgApi.post("/tickets/:id/time", { id: ticket.id }, { minutes, date, note }))) {
      setHours("");
      setNote("");
      setAdding(false);
    }
  };
  return (
    <Block
      title={t("ticket.timeLog")}
      icon={<Clock size={16} aria-hidden />}
      count={ticket.spentMinutes ? fmt.minutes(ticket.spentMinutes) : undefined}
      actions={
        canWork &&
        !adding && (
          <Button size="sm" icon={<Plus size={16} aria-hidden />} onClick={() => setAdding(true)}>
            {t("ticket.logTime")}
          </Button>
        )
      }
    >
      {adding && (
        <form
          className="mb-2 grid grid-cols-2 gap-2 rounded-card border border-line bg-surface p-3 shadow-raise"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Input value={hours} onChange={(e) => setHours(e.target.value)} inputMode="decimal" placeholder={t("ticket.hoursPlaceholder")} aria-label={t("ticket.hours")} autoFocus />
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} max={todayStr()} aria-label={t("ticket.date")} />
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("ticket.timeNote")} maxLength={300} className="col-span-2" aria-label={t("ticket.timeNote")} />
          <div className="col-span-2 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" type="submit" variant="primary" disabled={!minutes}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      )}
      {ticket.timeLogs.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {ticket.timeLogs.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-1.5 pl-3.5 pr-1">
              <span className="w-20 shrink-0 text-sm font-bold tabular-nums">{fmt.minutes(l.minutes)}</span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-semibold">{member(l.userId)?.name ?? "—"}</span>
                <span className="text-muted"> · {fmt.day(l.date)}</span>
                {l.note && <span className="block truncate text-muted">{l.note}</span>}
              </span>
              {l.userId === user.id || can("tickets.editAny") ? (
                <IconButton label={t("common.delete")} className="size-9" onClick={() => act(() => orgApi.del("/tickets/:id/time/:subId", { id: ticket.id, subId: l.id }))}>
                  <X size={16} aria-hidden />
                </IconButton>
              ) : (
                <span className="size-9" />
              )}
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}
