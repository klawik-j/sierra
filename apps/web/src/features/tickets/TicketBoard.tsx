import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { canWorkOnTicket, type AssetDto, type TicketDto, type TicketStatus } from "@sierra/shared";
import { AvatarStack } from "../../core/AvatarStack";
import { CategoryTag, DueBadge, PriorityMark, statusMeta } from "./badges";
import { cx } from "../../core/ui";
import { TicketLink } from "./drawer";
import { TicketCounters } from "./TicketRow";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";

const BOARD: TicketStatus[] = ["todo", "in_progress", "blocked", "done"];

/** Kanban: drag cards between columns on desktop; swipe between columns on phones. */
export function Board({ tickets, assets }: { tickets: TicketDto[]; assets: Map<string, AssetDto> }) {
  const t = useT();
  const { actor, orgId } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const qc = useQueryClient();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<TicketStatus | null>(null);

  const move = (id: string, status: TicketStatus) => {
    const ticket = tickets.find((x) => x.id === id);
    if (!ticket || ticket.status === status) return;
    // Move the card at once; the refetch after the request confirms or reverts it.
    qc.setQueryData<TicketDto[]>(["org", orgId, "tickets"], (old) => old?.map((x) => (x.id === id ? { ...x, status } : x)));
    void act(() => orgApi.patch("/tickets/:id", { id }, { status }));
  };

  return (
    <div className="relative -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 scrollbar-none sm:mx-0 sm:px-0 lg:snap-none">
      {BOARD.map((status) => {
        const items = tickets.filter((x) => x.status === status);
        const meta = statusMeta[status];
        return (
          <section
            key={status}
            aria-label={t(`status.${status}`)}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              setOver(status);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging) move(dragging, status);
              setDragging(null);
              setOver(null);
            }}
            className={cx("flex w-[82vw] max-w-sm shrink-0 snap-center flex-col rounded-card bg-surface-2 p-2 transition-colors duration-150 lg:w-auto lg:min-w-0 lg:max-w-none lg:flex-1", over === status && "bg-primary-soft ring-2 ring-primary/40")}
          >
            <h2 className="flex items-center gap-2 px-2 py-1.5 text-sm font-bold">
              <span className={cx("size-2.5 rounded-full", meta.dot)} aria-hidden />
              {t(`status.${status}`)}
              <span className="text-muted">{items.length}</span>
            </h2>
            <ul className="grid min-h-24 grid-cols-1 content-start gap-2">
              {items.map((ticket) => {
                const draggable = canWorkOnTicket(actor, ticket);
                return (
                  <li
                    key={ticket.id}
                    draggable={draggable}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", ticket.id);
                      setDragging(ticket.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                    className={cx("min-w-0 rounded-control", dragging === ticket.id && "opacity-40")}
                  >
                    <TicketLink ticketId={ticket.id} draggable={false} className={cx("block rounded-control border border-line bg-surface p-3 shadow-raise transition-colors duration-150 hover:border-primary", draggable && "lg:cursor-grab lg:active:cursor-grabbing")}>
                      <span className="flex items-start gap-2">
                        <span className={cx("min-w-0 flex-1 text-[0.9375rem] font-semibold leading-snug", status === "done" && "text-muted")}>{ticket.title}</span>
                        {status !== "done" && <PriorityMark priority={ticket.priority} />}
                      </span>
                      {ticket.assetIds.length > 0 && <span className="mt-1 block truncate text-xs text-muted">{ticket.assetIds.map((id) => assets.get(id)?.name).filter(Boolean).join(", ")}</span>}
                      <span className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted">
                        <span className="whitespace-nowrap font-semibold tabular-nums">{ticket.key}</span>
                        <CategoryTag categoryId={ticket.categoryId} />
                        <TicketCounters ticket={ticket} />
                      </span>
                      {(ticket.dueDate || ticket.assigneeIds.length > 0) && (
                        <span className="mt-2 flex min-h-6 items-center justify-between gap-2">
                          {ticket.dueDate ? <DueBadge day={ticket.dueDate} status={ticket.status} /> : <span />}
                          <AvatarStack userIds={ticket.assigneeIds} max={3} size={24} />
                        </span>
                      )}
                    </TicketLink>
                  </li>
                );
              })}
              {!items.length && <li className="flex min-h-20 items-center justify-center rounded-control border border-dashed border-line-strong/30 text-xs text-muted">{t("tickets.columnEmpty")}</li>}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
