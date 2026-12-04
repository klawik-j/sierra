import { CircleAlert } from "lucide-react";
import { useEffect, useId, useRef, type ComponentProps, type ReactNode, type SelectHTMLAttributes } from "react";
import { cx } from "./cx";

const controlClass =
  "w-full rounded-control border border-line-strong/60 bg-surface px-3.5 text-fg shadow-raise transition-[border-color,box-shadow] duration-150 placeholder:text-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25 disabled:bg-surface-2 disabled:text-muted";

export function Input({ className, ...rest }: ComponentProps<"input">) {
  return <input className={cx(controlClass, "min-h-tap", className)} {...rest} />;
}

export function Textarea({ className, rows = 3, ...rest }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cx(controlClass, "field-sizing-content max-h-[50dvh] min-h-20 py-2.5 leading-relaxed", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(controlClass, "min-h-tap appearance-none pr-10", optionClass, className)} style={CHEVRON_STYLE} {...rest}>
      {children}
    </select>
  );
}

// Arrow as inline style: arbitrary `bg-[…]` position classes get mistaken for a background colour by tailwind-merge
// and would knock out `bg-surface`.
const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%238d8778' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;

const CHEVRON_STYLE = { backgroundImage: CHEVRON, backgroundRepeat: "no-repeat", backgroundPosition: "right 0.75rem center", backgroundSize: "1.1rem" } as const;

/** The option list is drawn by the browser; give it the theme's colours explicitly. */
export const optionClass = "[&>option]:bg-surface [&>option]:text-fg";

export function Field({ label, hint, error, action, children, className }: { label: string; hint?: ReactNode; error?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  // The control comes before `action` in the DOM so the <label> targets the control, not the action button.
  return (
    <label data-invalid={error ? "" : undefined} className={cx("grid grid-cols-[minmax(0,1fr)_auto] content-start items-center gap-x-2", className)}>
      <span className="mb-1.5 flex min-h-6 items-center text-sm font-semibold text-fg">{label}</span>
      <span className={cx("col-span-2 row-start-2 block", error && "[&_input]:border-danger [&_select]:border-danger [&_textarea]:border-danger")}>{children}</span>
      {action && <span className="col-start-2 row-start-1 mb-1.5 flex items-center">{action}</span>}
      {error ? (
        <span role="alert" className="col-span-2 mt-1.5 flex items-start gap-1.5 text-sm font-semibold text-danger">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </span>
      ) : (
        hint && <span className="col-span-2 mt-1.5 block text-sm text-muted">{hint}</span>
      )}
    </label>
  );
}

/** Like Field, but for groups of controls (chips, pickers) where a wrapping <label> would misfire clicks. */
export function Group({ label, action, children, className }: { label: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className={className}>
      <div className="mb-1.5 flex min-h-6 items-center justify-between gap-2">
        <span className="text-sm font-semibold text-fg">{label}</span>
        {action}
      </div>
      {children}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={cx("flex min-h-tap items-center gap-3 py-1", disabled && "opacity-60")}>
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-semibold">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden
        className="relative h-7 w-12 shrink-0 rounded-full bg-surface-3 transition-colors duration-150 after:absolute after:left-0.5 after:top-0.5 after:size-6 after:rounded-full after:bg-surface after:shadow-raise after:transition-transform after:duration-150 peer-checked:bg-primary peer-checked:after:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
      />
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; label: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // On a narrow screen the options scroll sideways: keep the chosen one in view.
  useEffect(() => {
    const box = ref.current;
    const on = box?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    if (on.offsetLeft < box.scrollLeft || on.offsetLeft + on.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2;
  }, [value]);
  return (
    <div ref={ref} role="radiogroup" aria-label={label} className={cx("relative inline-flex max-w-full gap-1 overflow-x-auto rounded-control bg-surface-3 p-1 scrollbar-none", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            "inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[0.5rem] px-3 text-sm font-semibold transition-colors duration-150",
            o.value === value ? "bg-surface text-fg shadow-raise" : "text-muted hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Chip({ active, onClick, children, className }: { active?: boolean; onClick?: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        "inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm font-semibold transition-colors duration-150",
        active ? "border-primary bg-primary-soft text-primary-ink" : "border-line bg-surface text-muted hover:text-fg",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Stable id helper for label/input pairs outside <Field>. */
export const useFieldId = useId;
