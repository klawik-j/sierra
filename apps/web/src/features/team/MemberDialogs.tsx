import { useState } from "react";
import type { MemberDto, Role } from "@sierra/shared";
import { Button, Field, Input, Modal, Select, useConfirm } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors, type FieldErrors } from "../../core/validation";

export function RoleSelect({ value, onChange, roles }: { value: Role; onChange: (r: Role) => void; roles: readonly Role[] }) {
  const t = useT();
  return (
    <Field label={t("team.role")} hint={t(`team.roleHint.${value}`)}>
      <Select value={value} onChange={(e) => onChange(e.target.value as Role)}>
        {roles.map((r) => (
          <option key={r} value={r}>
            {t(`role.${r}`)}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function AddMember({ roles, onClose }: { roles: readonly Role[]; onClose: () => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", role: "employee" as Role });
  const form = useFormErrors({ name: t("auth.name"), email: t("auth.email"), phone: t("contacts.phone"), password: t("team.tempPassword"), role: t("team.role") });
  const edit = (patch: Partial<typeof f>) => {
    for (const key of Object.keys(patch)) form.clear(key);
    setF((prev) => ({ ...prev, ...patch }));
  };
  const submit = async () => {
    const found: FieldErrors = {};
    if (!f.name.trim()) found.name = t("invalid.required");
    if (!f.email.trim()) found.email = t("invalid.required");
    if (f.password.length < 8) found.password = t("invalid.minLength", { n: 8 });
    if (!form.check(found)) return;
    setBusy(true);
    const ok = await act(() => orgApi.post("/members", f), t("team.added"), form);
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={submit}
      title={t("team.addAccount")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t("team.addAccount")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <p className="text-sm text-muted">{t("team.addAccountText")}</p>
        <Field label={t("auth.name")} error={form.of("name")}>
          <Input value={f.name} onChange={(e) => edit({ name: e.target.value })} maxLength={120} autoComplete="off" />
        </Field>
        <Field label={t("auth.email")} error={form.of("email")}>
          <Input value={f.email} onChange={(e) => edit({ email: e.target.value })} autoComplete="off" inputMode="email" autoCapitalize="none" />
        </Field>
        <Field label={t("contacts.phone")} error={form.of("phone")}>
          <Input type="tel" value={f.phone} onChange={(e) => edit({ phone: e.target.value })} autoComplete="off" inputMode="tel" />
        </Field>
        <Field label={t("team.tempPassword")} hint={t("auth.passwordHint")} error={form.of("password")}>
          <Input value={f.password} onChange={(e) => edit({ password: e.target.value })} autoComplete="off" />
        </Field>
        <RoleSelect value={f.role} onChange={(role) => edit({ role })} roles={roles} />
      </div>
    </Modal>
  );
}

export function ManageMember({ member, roles, onClose }: { member: MemberDto; roles: readonly Role[]; onClose: () => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const { user } = useOrg();
  const [role, setRole] = useState(member.role);
  const [password, setPassword] = useState("");
  const ref = { id: member.userId };
  const resetPassword = async () => {
    if (await act(() => orgApi.post("/members/:id/password", ref, { password }), t("team.passwordSet"))) setPassword("");
  };
  const save = async () => {
    if (role === member.role || (await act(() => orgApi.patch("/members/:id", ref, { role }), t("common.saved")))) onClose();
  };
  const setActive = async (active: boolean) => {
    if (!active && !(await confirm({ title: t("team.deactivateTitle"), message: t("team.deactivateText", { name: member.name }), confirmLabel: t("team.deactivate"), danger: true }))) return;
    if (await act(() => orgApi.patch("/members/:id", ref, { active }))) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={save}
      title={member.name}
      footer={
        <>
          {member.active ? (
            <Button variant="danger" className="mr-auto" onClick={() => setActive(false)}>
              {t("team.deactivate")}
            </Button>
          ) : (
            <Button className="mr-auto" onClick={() => setActive(true)}>
              {t("team.reactivate")}
            </Button>
          )}
          <Button type="submit" variant="primary">
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <RoleSelect value={role} onChange={setRole} roles={roles} />
        {member.active && member.userId !== user.id && (
          <Field label={t("team.resetPassword")} hint={t("team.resetPasswordHint")}>
            <span className="flex gap-2">
              <Input value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} autoComplete="off" placeholder={t("auth.passwordHint")} />
              <Button disabled={password.length < 8} onClick={resetPassword}>
                {t("team.setPassword")}
              </Button>
            </span>
          </Field>
        )}
        <p className="text-sm text-muted">{t("team.deactivateHint")}</p>
      </div>
    </Modal>
  );
}
