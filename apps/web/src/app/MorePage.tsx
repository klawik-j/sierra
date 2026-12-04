import { Bell, Boxes, ChartColumn, ChevronRight, Clock, Contact, FileCheck2, FlaskConical, Rows3, Settings, Sprout, Users, type LucideIcon } from "lucide-react";
import { Link } from "react-router";
import { BuildingsIcon, FieldsIcon } from "../features/assets";
import { RoleBadge } from "../features/team";
import { Avatar, PageHeader } from "../core/ui";
import { useT } from "../core/i18n";
import { useOrg } from "../core/org";
import { useNotifications } from "../features/notifications";

/** Phone-only hub for the sections that do not fit in the bottom bar. */
export function MorePage() {
  const t = useT();
  const { user, role, org, can } = useOrg();
  const unread = (useNotifications().data ?? []).filter((n) => !n.readAt).length;
  const items: { to: string; icon: LucideIcon; label: string; hint: string; badge?: number }[] = [
    { to: "/worktime", icon: Clock, label: t("nav.worktime"), hint: t("more.worktime") },
    { to: "/buildings", icon: BuildingsIcon, label: t("nav.buildings"), hint: t("more.buildings") },
    { to: "/fields", icon: FieldsIcon, label: t("nav.fields"), hint: t("more.fields") },
    { to: "/crops", icon: Sprout, label: t("nav.crops"), hint: t("more.crops") },
    { to: "/rotation", icon: Rows3, label: t("nav.rotation"), hint: t("more.rotation") },
    { to: "/products", icon: FlaskConical, label: t("nav.products"), hint: t("more.products") },
    { to: "/stock", icon: Boxes, label: t("nav.stock"), hint: t("more.stock") },
    { to: "/records", icon: FileCheck2, label: t("nav.records"), hint: t("more.records") },
    ...(can("economics.manage") ? [{ to: "/economics", icon: ChartColumn, label: t("nav.economics"), hint: t("more.economics") }] : []),
    { to: "/contacts", icon: Contact, label: t("nav.contacts"), hint: t("more.contacts") },
    { to: "/team", icon: Users, label: t("nav.team"), hint: t("more.team") },
    { to: "/notifications", icon: Bell, label: t("nav.notifications"), hint: t("more.notifications"), badge: unread },
    { to: "/settings", icon: Settings, label: t("nav.settings"), hint: t("more.settings") },
  ];
  return (
    <>
      <PageHeader title={t("nav.more")} />
      <div className="grid max-w-xl grid-cols-1 gap-4">
        <Link to="/settings" className="flex items-center gap-3 rounded-card border border-line bg-surface p-4 shadow-raise">
          <Avatar name={user.name} size={48} className="ring-0" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-base font-bold">{user.name}</span>
            <span className="block truncate text-sm text-muted">{org.name}</span>
          </span>
          <RoleBadge role={role} />
        </Link>
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
          {items.map((i) => (
            <li key={i.to}>
              <Link to={i.to} className="flex min-h-16 items-center gap-3.5 px-4 py-2.5 hover:bg-surface-2">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-primary-soft text-primary-ink">
                  <i.icon size={20} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-bold">{i.label}</span>
                  <span className="block truncate text-sm text-muted">{i.hint}</span>
                </span>
                {!!i.badge && <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-danger px-1.5 text-xs font-bold text-surface">{i.badge}</span>}
                <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
