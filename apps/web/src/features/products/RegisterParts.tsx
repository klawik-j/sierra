import { AlertTriangle, BadgeCheck, Ban, Clock, ExternalLink } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { foldText, registerStatusAt, type RegisterProductDto, type RegisterStatus, type RegisterUseDto } from "@sierra/shared";
import { Badge, cx } from "../../core/ui";
import { todayStr, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useRegisterInfo } from "./queries";

const tones = { authorised: "primary", sale_off: "warn", use_up: "warn", expired: "danger", withdrawn: "danger" } as const;
const icons: Record<RegisterStatus, ReactNode> = {
  authorised: <BadgeCheck size={13} aria-hidden />,
  sale_off: <Clock size={13} aria-hidden />,
  use_up: <Clock size={13} aria-hidden />,
  expired: <Ban size={13} aria-hidden />,
  withdrawn: <Ban size={13} aria-hidden />,
};

/** The day a status is about: the end of the sale or use-up period, or when it left the register. */
export function statusDay(entry: RegisterProductDto, status: RegisterStatus) {
  if (status === "sale_off") return entry.saleUntil;
  if (status === "use_up" || status === "expired") return entry.useUntil;
  if (status === "withdrawn") return entry.withdrawnOn;
  return entry.authorisedUntil;
}

/** The words of a register product's status today (or on `day`). */
export function useStatusText() {
  const t = useT();
  const fmt = useFmt();
  return (entry: RegisterProductDto, day?: string) => {
    const status = registerStatusAt(entry, day ?? todayStr());
    const date = statusDay(entry, status);
    return { status, text: t(`registerStatus.${status}`, { date: date ? fmt.day(date) : "" }) };
  };
}

/** Where a register product stands today (or on `day`): authorised, sold until, used until, expired, withdrawn. */
export function RegisterBadge({ entry, day, className }: { entry: RegisterProductDto; day?: string; className?: string }) {
  const { status, text } = useStatusText()(entry, day);
  return (
    <Badge tone={tones[status]} icon={icons[status]} className={className}>
      {text}
    </Badge>
  );
}

/**
 * `text` with every word of `query` marked where it occurs, ignoring case and Polish letters ("zyto" marks "Żyto").
 */
export function Highlight({ text, query }: { text: string; query: string }) {
  const words = foldText(query).split(/\s+/).filter((w) => w.length >= 1);
  const folded = foldText(text);
  // Folding keeps one character per character for Polish text; anything else is shown unmarked.
  if (!words.length || folded.length !== text.length) return <>{text}</>;
  const marked = new Array<boolean>(text.length).fill(false);
  for (const w of words) for (let i = folded.indexOf(w); i >= 0; i = folded.indexOf(w, i + 1)) marked.fill(true, i, i + w.length);
  const parts: { text: string; mark: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1];
    if (last && last.mark === marked[i]) last.text += text[i];
    else parts.push({ text: text[i]!, mark: marked[i]! });
  }
  return (
    <>
      {parts.map((p, i) =>
        p.mark ? (
          <mark key={i} className="rounded-[3px] bg-accent/45 px-px text-inherit">
            {p.text}
          </mark>
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </>
  );
}

/** Where the data comes from and which month it is: "Rejestr MRiRW, stan na 30 lis 2026". */
export function RegisterNote({ className }: { className?: string }) {
  const t = useT();
  const fmt = useFmt();
  const info = useRegisterInfo();
  if (!info.data) return null;
  return <p className={cx("text-xs text-muted", className)}>{info.data.dataDate ? t("register.source", { date: fmt.day(info.data.dataDate) }) : t("register.notLoaded")}</p>;
}

/** The register's facts about a product: status, dates, kind, producer, substances, the ministry's label page. */
export function RegisterFacts({ entry }: { entry: RegisterProductDto }) {
  const t = useT();
  const fmt = useFmt();
  const rows: [string, ReactNode][] = [
    [t("register.kind"), entry.kind],
    [t("register.registrationNo"), entry.registrationNo],
    [t("register.substances"), entry.substances],
    [t("register.holder"), entry.holder],
    [t("register.authorisedUntil"), entry.authorisedUntil && fmt.day(entry.authorisedUntil)],
    [t("register.saleUntil"), entry.saleUntil && entry.saleUntil !== entry.authorisedUntil ? fmt.day(entry.saleUntil) : null],
    [t("register.useUntil"), entry.useUntil && entry.useUntil !== entry.authorisedUntil ? fmt.day(entry.useUntil) : null],
    [t("register.withdrawnOn"), entry.withdrawnOn && fmt.day(entry.withdrawnOn)],
  ];
  return (
    <div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <Fragment key={k}>
              <dt className="text-muted">{k}</dt>
              <dd className="min-w-0 break-words font-semibold">{v}</dd>
            </Fragment>
          ))}
      </dl>
      {entry.labelUrl && /^https:\/\//.test(entry.labelUrl) && (
        <a href={entry.labelUrl} target="_blank" rel="noreferrer" className="mt-2.5 inline-flex min-h-tap items-center gap-1.5 text-sm font-bold text-primary-ink underline-offset-2 hover:underline lg:min-h-9">
          <ExternalLink size={15} aria-hidden />
          {t("register.labels")}
        </a>
      )}
    </div>
  );
}

/** The uses on a label, each a card: crops, pests, dose, timing, method. */
export function LabelUses({ uses, query, wide }: { uses: RegisterUseDto[]; query?: string; wide?: boolean }) {
  const t = useT();
  if (!uses.length) return <p className="text-sm text-muted">{t("register.noUses")}</p>;
  return (
    <ul className={cx("grid grid-cols-1 items-start gap-2", wide && "lg:grid-cols-2")}>
      {uses.map((u, i) => (
        <li key={i} className="rounded-card border border-line bg-surface-2 p-3 text-sm">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">
            <span className="break-words">{query ? <Highlight text={u.crops} query={query} /> : u.crops}</span>
            {u.minorUse && <Badge tone="info">{t("register.minorUse")}</Badge>}
          </p>
          {u.pests && <p className="mt-1 break-words text-muted">{u.pests}</p>}
          <dl className="mt-2 grid grid-cols-1 gap-1.5">
            {u.dose && <UseRow label={t("register.dose")} text={u.dose} strong />}
            {u.timing && <UseRow label={t("register.timing")} text={u.timing} />}
            {u.method && <UseRow label={t("register.method")} text={u.method} />}
            {u.combined && <UseRow label={t("register.combined")} text={u.combined} />}
          </dl>
        </li>
      ))}
    </ul>
  );
}

function UseRow({ label, text, strong }: { label: string; text: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</dt>
      <dd className={cx("whitespace-pre-line break-words", strong && "font-semibold")}>{text}</dd>
    </div>
  );
}

/** A line that tells the user something about the label: a warning or a confirmation. */
export function LabelNote({ tone, children }: { tone: "warn" | "danger" | "ok"; children: ReactNode }) {
  return (
    <p className={cx("flex items-start gap-1.5 text-sm font-semibold", tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn" : "text-primary-ink")}>
      {tone === "ok" ? <BadgeCheck size={16} className="mt-0.5 shrink-0" aria-hidden /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />}
      <span className="min-w-0">{children}</span>
    </p>
  );
}
