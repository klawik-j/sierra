import { useCallback } from "react";
import { Link, useLocation, useNavigate, useSearchParams, type LinkProps } from "react-router";

// The ticket drawer is driven by the URL: `?t=<ticketId>` on any screen opens it, so it works as a deep link too.

const PARAM = "t";

export function useTicketDrawer() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const id = params.get(PARAM);
  const pushed = (location.state as { drawer?: boolean } | null)?.drawer === true;
  const open = useCallback(
    (ticketId: string) => {
      const next = new URLSearchParams(window.location.search);
      next.set(PARAM, ticketId);
      navigate({ search: next.toString() }, { state: { drawer: true } });
    },
    [navigate],
  );
  const close = useCallback(() => {
    // Opened from within the app: go back so the browser history stays clean. Deep link: just drop the parameter.
    if (pushed) return navigate(-1);
    const next = new URLSearchParams(window.location.search);
    next.delete(PARAM);
    navigate({ search: next.toString() }, { replace: true });
  }, [navigate, pushed]);
  return { id, open, close };
}

/** Link that opens a ticket in the drawer on top of the current screen. */
export function TicketLink({ ticketId, children, ...rest }: { ticketId: string } & Omit<LinkProps, "to" | "state">) {
  const [params] = useSearchParams();
  const next = new URLSearchParams(params);
  next.set(PARAM, ticketId);
  return (
    <Link to={{ search: next.toString() }} state={{ drawer: true }} {...rest}>
      {children}
    </Link>
  );
}
