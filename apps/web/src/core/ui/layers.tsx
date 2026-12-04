import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n";
import { cx } from "./cx";
import { IconButton } from "./buttons";

const layers: symbol[] = [];

let scrollLocks = 0;

/**
 * Registers an open overlay: locks page scroll and routes Escape to the top-most layer only.
 * Returns a check for "is this the top-most layer", for an overlay with keys of its own besides Escape.
 */
export function useLayer(open: boolean, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [id] = useState(() => Symbol());
  useEffect(() => {
    if (!open) return;
    layers.push(id);
    if (scrollLocks++ === 0) document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && layers[layers.length - 1] === id) {
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      layers.splice(layers.indexOf(id), 1);
      if (--scrollLocks === 0) document.body.style.overflow = "";
    };
  }, [open, id]);
  return useCallback(() => layers[layers.length - 1] === id, [id]);
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Keeps Tab inside the element and restores focus to the opener when it unmounts. */
export function useFocusTrap<E extends HTMLElement>(open: boolean) {
  const ref = useRef<E>(null);
  useEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const previous = document.activeElement as HTMLElement | null;
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("keydown", onKey);
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);
  return ref;
}

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** When set the panel is a <form>; put a submit button in `footer`. */
  onSubmit?: () => void;
  /** `xl`: room for a map beside a list on a large screen. */
  size?: "md" | "lg" | "xl";
  /** Stack above every other overlay, the full-screen photo viewer included: for a dialog anything on screen may open. */
  onTop?: boolean;
}

/** Bottom sheet on phones, centred dialog on larger screens. */
export function Modal({ open, onClose, title, children, footer, onSubmit, size = "md", onTop }: ModalProps) {
  const t = useT();
  useLayer(open, onClose);
  const ref = useFocusTrap<HTMLDivElement>(open);
  if (!open) return null;
  const body = (
    <>
      <header className="flex shrink-0 items-center gap-3 border-b border-line py-2 pl-5 pr-2">
        <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{title}</h2>
        <IconButton label={t("common.close")} onClick={onClose}>
          <X size={22} aria-hidden />
        </IconButton>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
      {footer && <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-line px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">{footer}</footer>}
    </>
  );
  const panelClass = "flex max-h-[92dvh] min-h-0 w-full flex-col";
  return createPortal(
    <div className={cx("fixed inset-0 flex items-end justify-center sm:items-center sm:p-6", onTop ? "z-[90]" : "z-[70]")}>
      <div className="absolute inset-0 animate-fade-in bg-scrim" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className={cx("relative flex w-full animate-sheet-in flex-col overflow-hidden rounded-t-sheet bg-surface shadow-pop outline-none sm:rounded-sheet", size === "xl" ? "sm:max-w-5xl" : size === "lg" ? "sm:max-w-2xl" : "sm:max-w-lg")}
      >
        {onSubmit ? (
          <form
            className={panelClass}
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              // React passes events up through portals: a dialog opened from another dialog's form must not submit that one too.
              e.stopPropagation();
              onSubmit();
            }}
          >
            {body}
          </form>
        ) : (
          <div className={panelClass}>{body}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}
