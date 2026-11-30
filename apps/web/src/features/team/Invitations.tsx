import { Copy, Share2, Trash2 } from "lucide-react";
import { useState } from "react";
import type { InvitationDto, Role } from "@sierra/shared";
import { RoleBadge } from "./RoleBadge";
import { Button, IconButton, Input, Modal } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useToast } from "../../core/toast";
import { RoleSelect } from "./MemberDialogs";

const inviteUrl = (token: string) => `${window.location.origin}/invite/${token}`;

function ShareLink({ url }: { url: string }) {
  const t = useT();
  const toast = useToast();
  const { org } = useOrg();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.push(t("team.linkCopied"));
    } catch {
      toast.push(t("team.copyFailed"), "error");
    }
  };
  return (
    <div className="flex items-center gap-2">
      <Input readOnly value={url} onFocus={(e) => e.target.select()} aria-label={t("team.inviteLink")} className="min-w-0 flex-1 text-sm" />
      <Button icon={<Copy size={17} aria-hidden />} onClick={copy}>
        {t("team.copy")}
      </Button>
      {typeof navigator.share === "function" && (
        <IconButton label={t("team.share")} onClick={() => void navigator.share({ title: "Sierra", text: t("team.shareText", { org: org.name }), url }).catch(() => undefined)}>
          <Share2 size={19} aria-hidden />
        </IconButton>
      )}
    </div>
  );
}

export function InviteRow({ invitation }: { invitation: InvitationDto }) {
  const t = useT();
  const fmt = useFmt();
  const orgApi = useOrgApi();
  const act = useAct();
  return (
    <li className="grid grid-cols-1 gap-2 px-3.5 py-3 sm:px-4">
      <div className="flex items-center gap-2">
        <RoleBadge role={invitation.role} />
        <span className="min-w-0 flex-1 truncate text-sm text-muted">
          {invitation.email ? `${invitation.email} · ` : ""}
          {t("team.inviteExpires", { date: fmt.day(invitation.expiresAt) })}
        </span>
        <IconButton label={t("team.revoke")} className="size-9" onClick={() => act(() => orgApi.del("/invitations/:id", { id: invitation.id }))}>
          <Trash2 size={17} aria-hidden />
        </IconButton>
      </div>
      <ShareLink url={inviteUrl(invitation.token)} />
    </li>
  );
}

export function Invite({ roles, onClose }: { roles: readonly Role[]; onClose: () => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const [role, setRole] = useState<Role>("employee");
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const create = async () => {
    setBusy(true);
    const res = await act(() => orgApi.post("/invitations", { role }));
    setBusy(false);
    if (res) setToken(res.token);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t("team.invite")}
      footer={
        token ? (
          <Button variant="primary" onClick={onClose}>
            {t("common.done")}
          </Button>
        ) : (
          <Button variant="primary" busy={busy} onClick={create}>
            {t("team.createLink")}
          </Button>
        )
      }
    >
      {token ? (
        <div className="grid grid-cols-1 gap-3">
          <p className="text-[0.9375rem]">{t("team.inviteReady")}</p>
          <ShareLink url={inviteUrl(token)} />
          <p className="text-sm text-muted">{t("team.inviteReadyHint")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          <p className="text-[0.9375rem] text-muted">{t("team.inviteText")}</p>
          <RoleSelect value={role} onChange={setRole} roles={roles} />
        </div>
      )}
    </Modal>
  );
}
