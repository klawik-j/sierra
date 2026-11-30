import { AtSign, MessageSquare, Send } from "lucide-react";
import { useState } from "react";
import type { TicketDetailDto } from "@sierra/shared";
import { PickerModal, useMemberItems } from "../../core/Pickers";
import { appendText, Avatar, Button, DictateButton, Textarea } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { Block } from "./TicketBlock";

export function Comments({ ticket, composer }: { ticket: TicketDetailDto; composer: React.RefObject<HTMLTextAreaElement | null> }) {
  const t = useT();
  const fmt = useFmt();
  const { member, activeMembers, user, can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const memberItems = useMemberItems();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [mentioning, setMentioning] = useState(false);

  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const ok = await act(() => orgApi.post("/tickets/:id/comments", { id: ticket.id }, { body: text }));
    setBusy(false);
    if (ok) setText("");
  };

  // Highlight "@Full Name" of current members.
  const names = activeMembers.map((m) => `@${m.name}`).sort((a, b) => b.length - a.length);
  const render = (body: string) => {
    if (!names.length) return body;
    const pattern = new RegExp(`(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
    return body.split(pattern).map((part, i) =>
      names.includes(part) ? (
        <span key={i} className="rounded-tag bg-primary-soft px-1 font-semibold text-primary-ink">
          {part}
        </span>
      ) : (
        part
      ),
    );
  };

  return (
    <Block title={t("ticket.comments")} icon={<MessageSquare size={16} aria-hidden />} count={ticket.comments.length || undefined}>
      {ticket.comments.length > 0 && (
        <ul className="mb-3 grid grid-cols-1 gap-3">
          {ticket.comments.map((c) => {
            const author = member(c.authorId);
            return (
              <li key={c.id} className="group flex gap-2.5">
                <Avatar name={author?.name ?? "?"} size={32} className="mt-0.5" />
                <div className="min-w-0 flex-1 rounded-card rounded-tl-md border border-line bg-surface px-3.5 py-2.5 shadow-raise">
                  <p className="flex items-baseline gap-2 text-sm">
                    <span className="font-bold">{author?.name ?? "—"}</span>
                    <span className="text-xs text-muted" title={fmt.dateTime(c.createdAt)}>
                      {fmt.ago(c.createdAt)}
                    </span>
                    {(c.authorId === user.id || can("tickets.editAny")) && (
                      <button type="button" onClick={() => act(() => orgApi.del("/tickets/:id/comments/:subId", { id: ticket.id, subId: c.id }))} className="ml-auto text-xs font-semibold text-muted opacity-0 hover:text-danger focus:opacity-100 group-hover:opacity-100">
                        {t("common.delete")}
                      </button>
                    )}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-[0.9375rem] leading-relaxed">{render(c.body)}</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="rounded-card border border-line-strong/50 bg-surface shadow-raise focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/25"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Textarea
          ref={composer}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
          }}
          placeholder={t("ticket.commentPlaceholder")}
          rows={2}
          aria-label={t("ticket.comment")}
          className="min-h-16 border-0 bg-transparent shadow-none focus:ring-0"
        />
        <div className="flex items-center gap-1.5 px-2 pb-2">
          <DictateButton onText={(spoken) => setText((p) => appendText(p, spoken))} />
          <button type="button" onClick={() => setMentioning(true)} className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-sm font-semibold text-muted hover:bg-surface-3 hover:text-fg" aria-label={t("ticket.mention")} title={t("ticket.mention")}>
            <AtSign size={16} aria-hidden />
          </button>
          <Button type="submit" size="sm" variant="primary" busy={busy} disabled={!text.trim()} icon={<Send size={15} aria-hidden />} className="ml-auto">
            {t("ticket.send")}
          </Button>
        </div>
      </form>
      <PickerModal
        open={mentioning}
        onClose={() => setMentioning(false)}
        title={t("ticket.mention")}
        items={memberItems.filter((m) => m.id !== user.id)}
        selected={[]}
        multiple={false}
        onChange={([id]) => {
          const m = member(id);
          if (m) setText((p) => `${p}${p && !/\s$/.test(p) ? " " : ""}@${m.name} `);
          setTimeout(() => composer.current?.focus(), 0);
        }}
      />
    </Block>
  );
}
