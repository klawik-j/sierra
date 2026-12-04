import { Search } from "lucide-react";
import { useState } from "react";
import type { RegisterProductDto } from "@sierra/shared";
import { cx, Input, Spinner } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useRegisterInfo, useRegisterSearch } from "./queries";
import { Highlight, RegisterBadge, RegisterNote, useStatusText } from "./RegisterParts";

/** One register product in a list of matches: name, status, kind and number, substances; the typed words marked. */
export function RegisterHit({ entry, query, onPick, note }: { entry: RegisterProductDto; query: string; onPick?: () => void; note?: string }) {
  const status = useStatusText()(entry);
  const Tag = onPick ? "button" : "div";
  return (
    <Tag
      // Marks inside words would break the name a screen reader reads out.
      {...(onPick ? { type: "button" as const, onClick: onPick, "aria-label": [entry.name, status.text, entry.kind, entry.registrationNo, note].filter(Boolean).join(", ") } : {})}
      className={cx("flex min-h-14 w-full flex-col items-start gap-0.5 rounded-control px-2 py-2 text-left", onPick && "transition-colors duration-150 hover:bg-surface-2")}
    >
      <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 break-words text-[0.9375rem] font-bold">
          <Highlight text={entry.name} query={query} />
        </span>
        <RegisterBadge entry={entry} />
        {note && <span className="text-xs font-semibold text-muted">{note}</span>}
      </span>
      <span className="text-sm text-muted">
        {entry.kind} · <Highlight text={entry.registrationNo} query={query} />
      </span>
      {entry.substances && (
        <span className="line-clamp-2 text-sm text-muted">
          <Highlight text={entry.substances} query={query} />
        </span>
      )}
    </Tag>
  );
}

/** Matches of the register for `query`, or why there are none. */
export function RegisterResults({ query, onPick, hide = [], note }: { query: string; onPick: (entry: RegisterProductDto) => void; hide?: string[]; note?: (entry: RegisterProductDto) => string | undefined }) {
  const t = useT();
  const info = useRegisterInfo();
  const found = useRegisterSearch(query);
  if (info.data && !info.data.dataDate) return <p className="py-3 text-sm text-muted">{t("register.notLoaded")}</p>;
  if (query.trim().length < 2) return <p className="py-3 text-sm text-muted">{t("register.typeMore")}</p>;
  if (!found.data) return <Spinner className="mx-auto my-4 block" />;
  const shown = found.data.filter((e) => !hide.includes(e.id));
  if (!shown.length) return <p className="py-3 text-sm text-muted">{t("register.nothing")}</p>;
  return (
    <ul className={cx("-mx-2 transition-opacity", found.isPlaceholderData && "opacity-60")} aria-label={t("register.results")}>
      {shown.map((e) => (
        <li key={e.id}>
          <RegisterHit entry={e} query={query} onPick={() => onPick(e)} note={note?.(e)} />
        </li>
      ))}
    </ul>
  );
}

/** A search field over the official register with its matches below. */
export function RegisterSearch({ onPick, initial = "", autoFocus }: { onPick: (entry: RegisterProductDto) => void; initial?: string; autoFocus?: boolean }) {
  const t = useT();
  const [query, setQuery] = useState(initial);
  return (
    <div>
      <div className="relative">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("register.searchPlaceholder")} className="pl-10" aria-label={t("register.search")} autoFocus={autoFocus} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />
      </div>
      <div className="mt-2 max-h-80 overflow-y-auto overscroll-contain">
        <RegisterResults query={query} onPick={onPick} />
      </div>
      <RegisterNote className="mt-2" />
    </div>
  );
}
