import { cx } from "./ui";

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cx("flex items-center gap-2.5", className)} translate="no">
      <svg viewBox="0 0 512 512" className="size-8 shrink-0" aria-hidden>
        <rect width="512" height="512" rx="112" className="fill-primary" />
        <path d="M64 372 196 176l72 104 44-60 136 152z" className="fill-on-primary" />
        <circle cx="372" cy="150" r="38" className="fill-accent" />
      </svg>
      <span className="text-xl font-extrabold tracking-tight">Sierra</span>
    </span>
  );
}
