import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams } from "react-router";
import type { BodyOf, RootRoutes } from "@sierra/shared";
import { Button, Field, Input, Spinner } from "../../core/ui";
import { ApiError, rootApi } from "../../core/api";
import { useT } from "../../core/i18n";
import { useMe } from "../../core/org";
import { errorText } from "../../core/queries";
import { logout } from "../../pages/SettingsPage";
import { AuthShell, ErrorNote, useAuthAction } from "../../pages/AuthPages";

export function InvitePage() {
  const t = useT();
  const { token = "" } = useParams();
  const me = useMe();
  const info = useQuery({ queryKey: ["invite", token], queryFn: () => rootApi.get("/api/invitations/:token", { token }), retry: false });
  const { run, busy, error } = useAuthAction("/");
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const accept = (body: BodyOf<RootRoutes["POST /api/invitations/:token/accept"]>) =>
    run(async () => {
      const { orgId } = await rootApi.post("/api/invitations/:token/accept", { token }, body);
      localStorage.setItem("sierra.org", orgId);
    });

  if (info.isPending || me.isPending) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (info.isError) {
    return (
      <AuthShell
        title={t("invite.invalidTitle")}
        text={info.error instanceof ApiError && info.error.code === "invite_invalid" ? t("err.invite_invalid") : errorText(t, info.error)}
        footer={
          <Link to="/login" className="font-bold text-primary-ink underline underline-offset-2">
            {t("auth.login")}
          </Link>
        }
      >
        {null}
      </AuthShell>
    );
  }
  const { orgName, role, invitedBy } = info.data;
  const intro = (
    <>
      {invitedBy ? t("invite.textBy", { who: invitedBy, org: orgName }) : t("invite.text", { org: orgName })} {t("invite.role", { role: t(`role.${role}`) })}
    </>
  );

  if (me.data) {
    return (
      <AuthShell title={t("invite.title", { org: orgName })} text={intro}>
        <div className="grid grid-cols-1 gap-4">
          <p className="text-[0.9375rem]">{t("invite.signedInAs", { name: me.data.user.name, email: me.data.user.email })}</p>
          <ErrorNote error={error} />
          <Button variant="primary" size="lg" busy={busy} onClick={() => accept({})}>
            {t("invite.join")}
          </Button>
          <Button variant="ghost" onClick={logout}>
            {t("invite.otherAccount")}
          </Button>
        </div>
      </AuthShell>
    );
  }
  return (
    <AuthShell
      title={t("invite.title", { org: orgName })}
      text={intro}
      footer={
        <>
          {t("auth.haveAccount")}{" "}
          <Link to={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} className="font-bold text-primary-ink underline underline-offset-2">
            {t("auth.login")}
          </Link>
        </>
      }
    >
      <form
        className="grid grid-cols-1 gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void accept(f);
        }}
      >
        <Field label={t("auth.name")}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" maxLength={120} required autoFocus />
        </Field>
        <Field label={t("auth.email")}>
          <Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="username" inputMode="email" required />
        </Field>
        <Field label={t("auth.password")} hint={t("auth.passwordHint")}>
          <Input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" minLength={8} required />
        </Field>
        <ErrorNote error={error} />
        <Button type="submit" variant="primary" size="lg" busy={busy}>
          {t("invite.join")}
        </Button>
      </form>
    </AuthShell>
  );
}
