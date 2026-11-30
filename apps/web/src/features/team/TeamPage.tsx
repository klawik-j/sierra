import { Link2, UserPlus } from "lucide-react";
import { useState } from "react";
import { manageableRoles, type MemberDto } from "@sierra/shared";
import { ContactIcons, MailLink, PhoneLink } from "../../core/ContactActions";
import { RoleBadge } from "./RoleBadge";
import { Avatar, Badge, Button, Card, PageHeader, Section } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useInvitations } from "./queries";
import { AddMember, ManageMember } from "./MemberDialogs";
import { InviteRow, Invite } from "./Invitations";

export function TeamPage() {
  const t = useT();
  const { members, role, can, user, org } = useOrg();
  const manage = can("members.manage");
  const invitations = useInvitations(manage);
  const [adding, setAdding] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<MemberDto | null>(null);
  const grantable = manageableRoles(role);
  const active = members.filter((m) => m.active);
  const inactive = members.filter((m) => !m.active);

  const row = (m: MemberDto) => (
    <li key={m.userId} className="flex items-center gap-3 px-3.5 py-3 sm:px-4">
      <Avatar name={m.name} size={40} className="ring-0" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="truncate text-[0.9375rem] font-bold">{m.name}</span>
          {m.userId === user.id && <span className="text-sm text-muted">({t("common.you")})</span>}
          <RoleBadge role={m.role} />
          {!m.active && <Badge tone="muted">{t("team.inactive")}</Badge>}
        </p>
        <div className="mt-0.5 hidden flex-wrap gap-x-4 text-sm sm:flex">
          {m.phone && <PhoneLink phone={m.phone} />}
          <MailLink email={m.email} />
        </div>
        <p className="truncate text-sm text-muted sm:hidden">{m.phone ?? m.email}</p>
      </div>
      {m.userId !== user.id && m.active && (
        <span className="sm:hidden">
          <ContactIcons who={{ phone: m.phone, email: m.phone ? null : m.email }} name={m.name} />
        </span>
      )}
      {manage && grantable.includes(m.role) && (
        <Button size="sm" onClick={() => setEditing(m)}>
          {t("team.manage")}
        </Button>
      )}
    </li>
  );

  return (
    <>
      <PageHeader
        title={t("nav.team")}
        subtitle={org.name}
        actions={
          manage && (
            <>
              <Button icon={<UserPlus size={18} aria-hidden />} onClick={() => setAdding(true)}>
                {t("team.addAccount")}
              </Button>
              <Button variant="primary" icon={<Link2 size={18} aria-hidden />} onClick={() => setInviting(true)}>
                {t("team.invite")}
              </Button>
            </>
          )
        }
      />
      <div className="grid max-w-3xl grid-cols-1 gap-6">
        <Section title={t("team.members")} count={active.length}>
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">{active.map(row)}</ul>
        </Section>

        {manage && (invitations.data?.length ?? 0) > 0 && (
          <Section title={t("team.pendingInvites")} count={invitations.data!.length}>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
              {invitations.data!.map((inv) => (
                <InviteRow key={inv.id} invitation={inv} />
              ))}
            </ul>
          </Section>
        )}

        {manage && inactive.length > 0 && (
          <Section title={t("team.former")} count={inactive.length}>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface opacity-80 shadow-raise">{inactive.map(row)}</ul>
          </Section>
        )}

        <Card className="p-4 text-sm text-muted">
          <p className="mb-2 font-bold text-fg">{t("team.rolesTitle")}</p>
          <ul className="grid grid-cols-1 gap-1.5">
            {(["owner", "admin", "employee"] as const).map((r) => (
              <li key={r} className="flex gap-2">
                <span className="w-28 shrink-0">
                  <RoleBadge role={r} />
                </span>
                <span>{t(`team.roleHint.${r}`)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {adding && <AddMember roles={grantable} onClose={() => setAdding(false)} />}
      {inviting && <Invite roles={grantable} onClose={() => setInviting(false)} />}
      {editing && <ManageMember member={editing} roles={grantable} onClose={() => setEditing(null)} />}
    </>
  );
}
