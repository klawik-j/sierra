import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "../i18n";
import { cx } from "./cx";

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx("rounded-card border border-line bg-surface shadow-raise", className)} {...rest}>
      {children}
    </div>
  );
}

export function Section({ title, count, actions, children, className }: { title: ReactNode; count?: number; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="mb-2.5 flex min-h-9 flex-wrap items-center gap-2">
        <h2 className="text-base font-bold">{title}</h2>
        {count !== undefined && <span className="rounded-full bg-surface-3 px-2 text-xs font-bold leading-5 text-muted">{count}</span>}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">{actions}</div>
      </div>
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3 lg:mb-7">
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-extrabold leading-tight tracking-tight lg:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-[0.9375rem] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

type Tone = "neutral" | "primary" | "info" | "warn" | "danger" | "muted";

const tones: Record<Tone, string> = {
  neutral: "bg-surface-3 text-fg",
  primary: "bg-primary-soft text-primary-ink",
  info: "bg-info-soft text-info",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  muted: "bg-surface-2 text-muted",
};

export function Badge({ tone = "neutral", icon, children, className }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-tag px-2 text-xs font-bold", tones[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

export function Avatar({ name, size = 28, className }: { name: string; size?: number; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span
      title={name}
      aria-hidden
      className={cx("inline-flex shrink-0 select-none items-center justify-center rounded-full font-bold text-white ring-2 ring-surface", className)}
      style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${hash} 42% 40%)` }}
    >
      {initials || "?"}
    </span>
  );
}

export function EmptyState({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card border border-dashed border-line-strong/40 px-6 py-10 text-center">
      {icon && <span className="mb-1 flex size-12 items-center justify-center rounded-full bg-primary-soft text-primary-ink">{icon}</span>}
      <p className="text-base font-bold">{title}</p>
      {text && <p className="max-w-sm text-sm text-muted">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("animate-spin text-muted", className)} size={24} aria-hidden />;
}

export function PageLoader() {
  const t = useT();
  return (
    <div role="status" className="flex min-h-[40dvh] flex-col items-center justify-center gap-3 text-sm text-muted">
      <Spinner />
      {t("common.loading")}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx("animate-pulse rounded-control bg-surface-3", className)} />;
}
