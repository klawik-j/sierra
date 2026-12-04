import { ExternalLink, FileText, KeyRound, PlugZap, RefreshCw, Unplug } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { isNip, type KsefEnvironment, type KsefStatusDto } from "@sierra/shared";
import { Badge, Button, buttonClass, Field, Input, Modal, Segmented, tapHeight, tapHeightOptions, Textarea, Toggle } from "../../core/ui";
import { todayStr, useFmt } from "../../core/format";
import { useT, type TKey } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { connectionState, defaultFrom, expiresWithin, tokenHints } from "./logic";
import { useKsefStatus } from "./queries";

/** The state of the connection as a badge: connected, downloading, needs a new token, ... */
export function KsefStateBadge({ status }: { status: KsefStatusDto }) {
  const t = useT();
  const state = connectionState(status);
  return (
    <Badge tone={state.tone} icon={state.key === "syncing" ? <RefreshCw size={12} className="animate-spin" aria-hidden /> : undefined}>
      {t(`ksef.state.${state.key}`)}
    </Badge>
  );
}

/** What went wrong last, in words, with KSeF's own when it gave them. */
export function KsefError({ status }: { status: KsefStatusDto }) {
  const t = useT();
  if (!status.error) return null;
  const key = `err.${status.error}` as TKey;
  const text = t(key);
  return (
    <div className={status.state === "reconnect" ? "rounded-control border border-danger/40 bg-danger-soft p-3 text-sm" : "rounded-control border border-warn/40 bg-warn-soft p-3 text-sm"} role="alert">
      <p className="font-semibold">{text === key ? status.error : text}</p>
      {status.errorDetail && <p className="mt-1 break-words text-muted">{t("ksef.ksefSays", { text: status.errorDetail })}</p>}
    </div>
  );
}

/** How to make a token in the ministry's app, step by step. */
function TokenSteps() {
  const t = useT();
  return (
    <details className="rounded-control border border-line bg-surface-2 p-3 text-sm [&[open]>summary]:mb-2" open>
      <summary className="flex min-h-9 cursor-pointer items-center gap-2 font-bold max-lg:min-h-tap">
        <KeyRound size={16} aria-hidden />
        {t("ksef.steps.title")}
      </summary>
      <ol className="ml-5 grid list-decimal gap-1.5">
        <li>
          {t("ksef.steps.open")}{" "}
          <a href="https://ap.ksef.mf.gov.pl" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary-ink underline">
            ap.ksef.mf.gov.pl <ExternalLink size={13} aria-hidden />
          </a>
        </li>
        <li>{t("ksef.steps.login")}</li>
        <li>{t("ksef.steps.generate")}</li>
        <li>{t("ksef.steps.permission")}</li>
        <li>{t("ksef.steps.validity")}</li>
        <li>{t("ksef.steps.copy")}</li>
      </ol>
      <p className="mt-2 text-muted">{t("ksef.steps.safety")}</p>
    </details>
  );
}

function ConnectForm({ status, onDone }: { status: KsefStatusDto; onDone: () => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const [f, setF] = useState({ nip: status.nip ?? "", token: "", from: status.syncFrom ?? defaultFrom(todayStr()), environment: status.environment as KsefEnvironment });
  const [busy, setBusy] = useState(false);
  const hints = tokenHints(f.token);
  const nip = f.nip.replace(/^\s*PL/i, "").replace(/[\s-]/g, "");
  const nipError = nip && !isNip(nip) ? t("ksef.nipInvalid") : hints.nip && nip && hints.nip !== nip ? t("err.ksef_token_wrong_nip") : undefined;
  const setToken = (token: string) => {
    const found = tokenHints(token).nip;
    setF((prev) => ({ ...prev, token, nip: !prev.nip && found ? found : prev.nip }));
  };
  const submit = async () => {
    setBusy(true);
    const done = await act(() => orgApi.put("/ksef", f), t("ksef.connected"));
    setBusy(false);
    if (done) onDone();
  };
  return (
    <form
      className="grid grid-cols-1 gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TokenSteps />
      <Field label={t("ksef.token")} hint={hints.expiry ? t("ksef.tokenExpiry", { day: hints.expiry }) : t("ksef.tokenHint")}>
        <Textarea value={f.token} onChange={(e) => setToken(e.target.value)} rows={3} required autoComplete="off" spellCheck={false} className="font-mono text-sm" placeholder="20261204-EC-…|nip-…|exp-…|…" />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t("ksef.nip")} error={nipError}>
          <Input value={f.nip} onChange={(e) => setF({ ...f, nip: e.target.value })} required inputMode="numeric" autoComplete="off" maxLength={16} />
        </Field>
        <Field label={t("ksef.from")} hint={t("ksef.fromHint")}>
          <Input type="date" value={f.from} max={todayStr()} onChange={(e) => setF({ ...f, from: e.target.value })} required />
        </Field>
      </div>
      {status.testAllowed && (
        <div>
          <p className="mb-1.5 text-sm font-semibold">{t("ksef.environment")}</p>
          <Segmented className={tapHeightOptions} label={t("ksef.environment")} value={f.environment} onChange={(environment) => setF({ ...f, environment })} options={(["prod", "test"] as const).map((v) => ({ value: v, label: t(`ksef.env.${v}`) }))} />
          {f.environment === "test" && <p className="mt-1.5 text-sm text-muted">{t("ksef.env.testHint")}</p>}
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {status.connected && <Button onClick={onDone}>{t("common.cancel")}</Button>}
        <Button type="submit" variant="primary" busy={busy} disabled={!f.token.trim() || !nip || !!nipError} icon={<PlugZap size={18} aria-hidden />}>
          {status.connected ? t("ksef.reconnect") : t("ksef.connect")}
        </Button>
      </div>
    </form>
  );
}

function Disconnect({ onClose }: { onClose: () => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const done = await act(() => orgApi.del("/ksef", all ? { invoices: "all" } : {}), t("ksef.disconnected"));
    setBusy(false);
    if (done) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t("ksef.disconnectTitle")}
      onSubmit={submit}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="danger" busy={busy}>
            {t("ksef.disconnect")}
          </Button>
        </>
      }
    >
      <p className="text-sm">{t("ksef.disconnectText")}</p>
      <div className="mt-3">
        <Toggle checked={all} onChange={setAll} label={t("ksef.disconnectInvoices")} hint={t("ksef.disconnectInvoicesHint")} />
      </div>
    </Modal>
  );
}

/** Settings → KSeF: connect the farm with a KSeF token (owner), see how the connection is doing, reconnect, disconnect. */
export function KsefConnection() {
  const t = useT();
  const fmt = useFmt();
  const status = useKsefStatus();
  const [editing, setEditing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const s = status.data;
  if (!s) return <p className="text-sm text-muted">{t("common.loading")}</p>;
  if (!s.secretsReady) return <p className="text-sm text-muted">{t("ksef.noSecrets")}</p>;
  if (!s.connected || editing) return <ConnectForm status={s} onDone={() => setEditing(false)} />;
  const facts: [string, string][] = [
    [t("ksef.nip"), s.nip ?? ""],
    [t("ksef.lastSync"), s.lastSyncAt ? `${fmt.dateTime(s.lastSyncAt)}${s.lastSyncCount !== null ? ` · ${t("ksef.newInvoices", { n: s.lastSyncCount })}` : ""}` : t("ksef.notYet")],
    [t("ksef.syncedTo"), s.syncedTo ? fmt.dateTime(s.syncedTo) : t("ksef.fromDay", { day: fmt.day(s.syncFrom!) })],
    [t("ksef.validTo"), s.tokenValidTo ? fmt.day(s.tokenValidTo) : t("ksef.validUnknown")],
  ];
  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <KsefStateBadge status={s} />
        {s.environment === "test" && <Badge tone="warn">{t("ksef.env.testBadge")}</Badge>}
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
        {facts.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="min-w-0 break-words font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      <KsefError status={s} />
      {expiresWithin(s.tokenValidTo, 30) && s.state !== "reconnect" && <p className="text-sm font-semibold text-warn">{t("ksef.expiringText")}</p>}
      <div className="flex flex-wrap gap-2">
        <Link to="/economics?view=invoices" className={buttonClass({ className: tapHeight })}>
          <FileText size={18} aria-hidden />
          {t("ksef.inbox", { n: s.inbox })}
        </Link>
        <Button variant={s.state === "reconnect" ? "primary" : "secondary"} icon={<KeyRound size={18} aria-hidden />} onClick={() => setEditing(true)}>
          {t("ksef.newToken")}
        </Button>
        <Button variant="danger" icon={<Unplug size={18} aria-hidden />} onClick={() => setLeaving(true)}>
          {t("ksef.disconnect")}
        </Button>
      </div>
      {leaving && <Disconnect onClose={() => setLeaving(false)} />}
    </div>
  );
}
