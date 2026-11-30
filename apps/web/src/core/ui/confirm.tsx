import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { useT } from "../i18n";
import { Button } from "./buttons";
import { Modal } from "./layers";

interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  danger?: boolean;
}

const ConfirmCtx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void; opener: HTMLElement | null }) | null>(null);
  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setState({ ...o, resolve, opener: document.activeElement as HTMLElement | null })), []);
  const finish = (v: boolean) => {
    // Focus goes back to what asked the question, so the overlay it sits in (the photo viewer) keeps the keyboard.
    // The Modal's focus trap cannot do this: by the time it looks, the confirm button has already taken focus.
    state?.opener?.focus({ preventScroll: true });
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => finish(false)}
        title={state?.title ?? ""}
        onTop
        footer={
          <>
            <Button variant="ghost" onClick={() => finish(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant={state?.danger ? "danger" : "primary"} onClick={() => finish(true)} autoFocus>
              {state?.confirmLabel ?? t("common.confirm")}
            </Button>
          </>
        }
      >
        <p className="text-[0.9375rem] text-muted">{state?.message}</p>
      </Modal>
    </ConfirmCtx.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmCtx);
