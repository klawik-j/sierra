import { Check, Plus, X } from "lucide-react";
import { useState } from "react";
import type { TicketDetailDto } from "@sierra/shared";
import { Button, cx, IconButton, Input } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { Block } from "./TicketBlock";

export function Checklist({ ticket, canWork }: { ticket: TicketDetailDto; canWork: boolean }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const [text, setText] = useState("");
  const ref = { id: ticket.id };
  if (!ticket.checklist.length && !canWork) return null;
  const add = async () => {
    if (!text.trim()) return;
    const value = text;
    setText("");
    await act(() => orgApi.post("/tickets/:id/checklist", ref, { text: value }));
  };
  return (
    <Block title={t("ticket.checklist")} count={ticket.checklistTotal ? `${ticket.checklistDone}/${ticket.checklistTotal}` : undefined}>
      {ticket.checklistTotal > 0 && (
        <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${(ticket.checklistDone / ticket.checklistTotal) * 100}%` }} />
        </div>
      )}
      <ul className="grid grid-cols-1 gap-0.5">
        {ticket.checklist.map((item) => (
          <li key={item.id} className="group flex items-center gap-1">
            <label className={cx("flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-control px-1.5", canWork && "hover:bg-surface-2")}>
              <input type="checkbox" className="peer sr-only" checked={item.done} disabled={!canWork} onChange={(e) => act(() => orgApi.patch("/tickets/:id/checklist/:subId", { ...ref, subId: item.id }, { done: e.target.checked }))} />
              <span className="flex size-6 shrink-0 items-center justify-center rounded-md border-2 border-line-strong/60 text-transparent transition-colors duration-150 peer-checked:border-primary peer-checked:bg-primary peer-checked:text-on-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring">
                <Check size={15} strokeWidth={3.5} aria-hidden />
              </span>
              <span className={cx("min-w-0 break-words text-[0.9375rem]", item.done && "text-muted line-through")}>{item.text}</span>
            </label>
            {canWork && (
              <IconButton label={`${t("common.remove")}: ${item.text}`} className="size-9 opacity-60 hover:opacity-100" onClick={() => act(() => orgApi.del("/tickets/:id/checklist/:subId", { ...ref, subId: item.id }))}>
                <X size={16} aria-hidden />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
      {canWork && (
        <form
          className="mt-1.5 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("ticket.checklistAdd")} maxLength={300} aria-label={t("ticket.checklistAdd")} />
          <Button type="submit" icon={<Plus size={18} aria-hidden />} disabled={!text.trim()} aria-label={t("common.add")} />
        </form>
      )}
    </Block>
  );
}
