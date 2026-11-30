import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { Brand } from "../../core/Brand";
import { Button, Card, Field, Input } from "../../core/ui";
import { rootApi } from "../../core/api";
import { useLocale, useT } from "../../core/i18n";
import { useMe } from "../../core/org";
import { errorText } from "../../core/queries";

const safeNext = (value: string | null) => (value && value.startsWith("/") && !value.startsWith("//") ? value : "/");

export function AuthShell({ title, text, children, footer }: { title: string; text?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  const { locale, setLocale } = useLocale();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-7 flex items-center justify-between">
          <Brand />
          <button type="button" onClick={() => setLocale(locale === "pl" ? "en" : "pl")} className="min-h-tap rounded-control px-2 text-sm font-bold text-muted hover:text-fg" aria-label="Language / Język">
            {locale === "pl" ? "English" : "Polski"}
          </button>
        </div>
        <Card className="p-5 sm:p-7">
          <h1 className="text-2xl font-extrabold tracking-tight">{title}</h1>
          {text && <p className="mt-1.5 text-[0.9375rem] text-muted">{text}</p>}
          <div className="mt-5">{children}</div>
        </Card>
        {footer && <p className="mt-5 text-center text-[0.9375rem] text-muted">{footer}</p>}
      </div>
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  const t = useT();
  if (!error) return null;
  return (
    <p role="alert" className="rounded-control bg-danger-soft px-3.5 py-2.5 text-sm font-semibold text-danger">
      {errorText(t, error)}
    </p>
  );
}

const useAuthConfig = () => useQuery({ queryKey: ["auth-config"], queryFn: () => rootApi.get("/api/auth/config"), staleTime: Infinity });

/** Runs an auth request, then reloads the session and navigates. */
export function useAuthAction(next: string) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      qc.clear();
      navigate(next, { replace: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return { run, busy, error };
}

export function LoginPage() {
  const t = useT();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const config = useAuthConfig();
  const me = useMe();
  const { run, busy, error } = useAuthAction(next);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  if (me.data && !busy) return <Navigate to={next} replace />;
  return (
    <AuthShell
      title={t("auth.loginTitle")}
      text={t("auth.loginText")}
      footer={
        config.data?.allowSignup && (
          <>
            {t("auth.noAccount")}{" "}
            <Link to="/register" className="font-bold text-primary-ink underline underline-offset-2">
              {t("auth.registerLink")}
            </Link>
          </>
        )
      }
    >
      <form
        className="grid grid-cols-1 gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => rootApi.post("/api/auth/login", { email, password }));
        }}
      >
        <Field label={t("auth.email")}>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" inputMode="email" required autoFocus />
        </Field>
        <Field label={t("auth.password")}>
          <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </Field>
        <ErrorNote error={error} />
        <Button type="submit" variant="primary" size="lg" busy={busy}>
          {t("auth.login")}
        </Button>
      </form>
    </AuthShell>
  );
}

export function RegisterPage() {
  const t = useT();
  const { locale } = useLocale();
  const { run, busy, error } = useAuthAction("/");
  const [f, setF] = useState({ name: "", orgName: "", email: "", password: "" });
  const bind = (key: keyof typeof f) => ({ value: f[key], onChange: (e: { target: { value: string } }) => setF((p) => ({ ...p, [key]: e.target.value })) });
  return (
    <AuthShell
      title={t("auth.registerTitle")}
      text={t("auth.registerText")}
      footer={
        <>
          {t("auth.haveAccount")}{" "}
          <Link to="/login" className="font-bold text-primary-ink underline underline-offset-2">
            {t("auth.login")}
          </Link>
        </>
      }
    >
      <form
        className="grid grid-cols-1 gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => rootApi.post("/api/auth/register", { ...f, locale }));
        }}
      >
        <Field label={t("auth.name")}>
          <Input {...bind("name")} autoComplete="name" maxLength={120} required autoFocus />
        </Field>
        <Field label={t("auth.farmName")} hint={t("auth.farmNameHint")}>
          <Input {...bind("orgName")} autoComplete="organization" maxLength={120} required />
        </Field>
        <Field label={t("auth.email")}>
          <Input type="email" {...bind("email")} autoComplete="username" inputMode="email" required />
        </Field>
        <Field label={t("auth.password")} hint={t("auth.passwordHint")}>
          <Input type="password" {...bind("password")} autoComplete="new-password" minLength={8} required />
        </Field>
        <ErrorNote error={error} />
        <Button type="submit" variant="primary" size="lg" busy={busy}>
          {t("auth.register")}
        </Button>
      </form>
    </AuthShell>
  );
}
