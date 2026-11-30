import type { ReactNode } from "react";

export function Block({ title, icon, count, actions, children }: { title: string; icon?: ReactNode; count?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 flex min-h-8 items-center gap-2">
        {icon && <span className="text-muted">{icon}</span>}
        <h3 className="text-sm font-bold uppercase tracking-wide text-muted">{title}</h3>
        {count !== undefined && <span className="text-sm font-semibold text-muted">{count}</span>}
        <div className="ml-auto flex items-center gap-1.5">{actions}</div>
      </div>
      {children}
    </section>
  );
}
