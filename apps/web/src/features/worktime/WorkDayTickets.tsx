import { ClipboardList, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { canWorkOnTicket, isOpenStatus, type WorkTicketTimeDto } from "@sierra/shared";
import { PickerModal, type PickItem } from "../../core/Pickers";
import { Button, Group, Input, Spinner } from "../../core/ui";
import { parseHours, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useTickets, useTicketDrawer } from "../tickets";

interface Props {
  /** False while the day is a day of leave: nothing is drawn, but a ticket that was being picked is remembered. */
  show: boolean;
  date: string;
  /** The day is the viewer's own: ticket time is always logged as the person doing the work. */
  self: boolean;
  editable: boolean;
  pending: boolean;
  /** Time already logged on tickets that day. */
  onTickets: WorkTicketTimeDto[];
  /** Closes the day dialog, before a ticket is opened in the drawer. */
  onClose: () => void;
}

/** The tickets a person logged time on that day, and adding time to one more. Independent of the day's total. */
export function WorkDayTickets({ show, date, self, editable, pending, onTickets, onClose }: Props) {
  const t = useT();
  const fmt = useFmt();
  const { user, actor } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const drawer = useTicketDrawer();
  const allTickets = useTickets();
  const ticketMinutes = onTickets.reduce((sum, x) => sum + x.minutes, 0);

  const [picking, setPicking] = useState(false);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [ticketHours, setTicketHours] = useState("");
  const candidates = useMemo<PickItem[]>(() => {
    const list = (allTickets.data ?? []).filter((x) => canWorkOnTicket(actor, x) && (isOpenStatus(x.status) || x.updatedAt.slice(0, 10) >= date));
    const rank = (x: (typeof list)[number]) => (x.assigneeIds.includes(user.id) ? 0 : 1);
    return list
      .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt))
      .map((x) => ({ id: x.id, label: x.title, sub: x.key, group: t(rank(x) === 0 ? "worktime.ticketsMine" : "worktime.ticketsOther"), icon: <ClipboardList size={18} className="shrink-0 text-muted" aria-hidden /> }));
  }, [allTickets.data, actor, user.id, date, t]);
  const picked = allTickets.data?.find((x) => x.id === ticketId);
  const ticketMin = parseHours(ticketHours);
  const addTicketTime = async () => {
    if (!picked || !ticketMin) return;
    if (await act(() => orgApi.post("/tickets/:id/time", { id: picked.id }, { minutes: ticketMin, date }))) {
      setTicketId(null);
      setTicketHours("");
    }
  };
  const openTicket = (id: string) => {
    onClose();
    drawer.open(id);
  };

  if (!show) return null;
  return (
    <>
      <Group label={t("worktime.tickets")} action={ticketMinutes > 0 ? <span className="text-sm font-semibold text-muted">{fmt.minutes(ticketMinutes)}</span> : undefined}>
        {pending ? (
          <Spinner className="size-5" />
        ) : (
          <>
            {onTickets.length > 0 && (
              <ul className="mb-2 divide-y divide-line overflow-hidden rounded-control border border-line">
                {onTickets.map((x) => (
                  <li key={x.ticketId}>
                    <button type="button" onClick={() => openTicket(x.ticketId)} className="flex min-h-11 w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-surface-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{x.ticketTitle}</span>
                        <span className="block text-xs tabular-nums text-muted">{x.ticketKey}</span>
                      </span>
                      <span className="shrink-0 text-sm font-bold tabular-nums">{fmt.minutes(x.minutes)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!onTickets.length && <p className="mb-2 text-sm text-muted">{t(self ? "worktime.ticketsNone" : "worktime.ticketsNoneOther")}</p>}
            {self && editable && !picked && (
              <Button size="sm" icon={<Plus size={16} aria-hidden />} onClick={() => setPicking(true)}>
                {t("worktime.addTicketTime")}
              </Button>
            )}
            {picked && (
              <div className="grid grid-cols-1 gap-2 rounded-control border border-line bg-surface-2 p-2.5">
                <p className="truncate text-sm font-semibold">
                  <span className="tabular-nums text-muted">{picked.key}</span> {picked.title}
                </p>
                <div className="flex gap-2">
                  <Input
                    value={ticketHours}
                    onChange={(e) => setTicketHours(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void addTicketTime();
                      }
                    }}
                    inputMode="decimal"
                    placeholder={t("ticket.hoursPlaceholder")}
                    aria-label={t("ticket.hours")}
                    autoFocus
                  />
                  <Button variant="soft" disabled={!ticketMin} onClick={addTicketTime}>
                    {t("common.add")}
                  </Button>
                  <Button variant="ghost" onClick={() => setTicketId(null)}>
                    {t("common.cancel")}
                  </Button>
                </div>
              </div>
            )}
            {self && <p className="mt-2 text-xs text-muted">{t("worktime.ticketsHint")}</p>}
          </>
        )}
      </Group>
      <PickerModal open={picking} onClose={() => setPicking(false)} title={t("worktime.addTicketTime")} items={candidates} selected={[]} multiple={false} onChange={([id]) => setTicketId(id ?? null)} emptyText={t("worktime.noTicketsToPick")} />
    </>
  );
}
