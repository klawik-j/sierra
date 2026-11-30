import { useQueryClient } from "@tanstack/react-query";
import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { locales, type Locale } from "@sierra/shared";
import { Button, Field, Input, Segmented, Select } from "../../core/ui";
import { rootApi } from "../../core/api";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { errorText } from "../../core/queries";
import { useTheme, type ThemePref } from "../../core/theme";
import { useToast } from "../../core/toast";
import { Panel } from "./Panel";

export function Profile() {
  const t = useT();
  const { user } = useOrg();
  const { setLocale } = useLocale();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: user.name, phone: user.phone ?? "", locale: user.locale });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await rootApi.patch("/api/me", f);
      setLocale(f.locale);
      await qc.invalidateQueries();
      toast.push(t("common.saved"));
    } catch (err) {
      toast.push(errorText(t, err), "error");
    }
    setBusy(false);
  };
  return (
    <Panel title={t("settings.profile")} text={user.email}>
      <form
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t("auth.name")}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} required autoComplete="name" />
        </Field>
        <Field label={t("contacts.phone")} hint={t("settings.phoneHint")}>
          <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={40} autoComplete="tel" inputMode="tel" />
        </Field>
        <Field label={t("settings.language")}>
          <Select value={f.locale} onChange={(e) => setF({ ...f, locale: e.target.value as Locale })}>
            {locales.map((l) => (
              <option key={l} value={l}>
                {l === "pl" ? "Polski" : "English"}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex items-end justify-end">
          <Button type="submit" variant="primary" busy={busy} disabled={!f.name.trim()}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

export function Appearance() {
  const t = useT();
  const [theme, setTheme] = useTheme();
  return (
    <Panel title={t("settings.appearance")} text={t("settings.appearanceText")}>
      <Segmented<ThemePref>
        label={t("settings.theme")}
        value={theme}
        onChange={setTheme}
        options={[
          { value: "system", label: <><Monitor size={16} aria-hidden />{t("settings.theme.system")}</> },
          { value: "light", label: <><Sun size={16} aria-hidden />{t("settings.theme.light")}</> },
          { value: "dark", label: <><Moon size={16} aria-hidden />{t("settings.theme.dark")}</> },
        ]}
        className="flex w-full sm:w-auto"
      />
    </Panel>
  );
}

export function Password() {
  const t = useT();
  const toast = useToast();
  const [f, setF] = useState({ current: "", next: "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await rootApi.post("/api/me/password", f);
      setF({ current: "", next: "" });
      toast.push(t("settings.passwordChanged"));
    } catch (err) {
      toast.push(errorText(t, err), "error");
    }
    setBusy(false);
  };
  return (
    <Panel title={t("settings.password")} text={t("settings.passwordText")}>
      <form
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t("settings.currentPassword")}>
          <Input type="password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} autoComplete="current-password" required />
        </Field>
        <Field label={t("settings.newPassword")} hint={t("auth.passwordHint")}>
          <Input type="password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} autoComplete="new-password" minLength={8} required />
        </Field>
        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" busy={busy} disabled={!f.current || f.next.length < 8}>
            {t("settings.changePassword")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
