import { Loader2 } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "soft";

type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover shadow-raise",
  secondary: "bg-surface text-fg border border-line hover:bg-surface-2 shadow-raise",
  soft: "bg-primary-soft text-primary-ink hover:brightness-95",
  ghost: "text-fg hover:bg-surface-3",
  danger: "bg-danger-soft text-danger hover:brightness-95",
};

const sizes: Record<Size, string> = {
  sm: "min-h-9 px-3 text-sm gap-1.5",
  md: "min-h-tap px-4 text-[0.9375rem] gap-2",
  lg: "min-h-12 px-5 text-base gap-2",
};

/**
 * For a small control (`size="sm"`, a chip, a link in a line of text) on a screen that is used by touch:
 * the full tap height on the phone and tablet layout, compact as before on the desktop one.
 */
export const tapHeight = "max-lg:min-h-tap";

/** The same for a `Segmented` switch, whose options are what a finger taps: pass it as the switch's `className`. */
export const tapHeightOptions = "max-lg:[&>button]:min-h-tap";

export function buttonClass({ variant = "secondary", size = "md", className }: { variant?: Variant; size?: Size; className?: string } = {}) {
  return cx(
    "inline-flex shrink-0 items-center justify-center rounded-control font-semibold transition-[background-color,filter,transform] duration-150 active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100",
    variants[variant],
    sizes[size],
    className,
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  busy?: boolean;
}

export function Button({ variant, size, icon, busy, className, children, type = "button", disabled, ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClass({ variant, size, className })} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

export const iconButtonClass = (className?: string) =>
  cx("inline-flex size-tap shrink-0 items-center justify-center rounded-control text-muted transition-colors duration-150 hover:bg-surface-3 hover:text-fg disabled:opacity-50", className);

export function IconButton({ label, className, children, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type={type} className={iconButtonClass(className)} aria-label={label} title={label} {...rest}>
      {children}
    </button>
  );
}
