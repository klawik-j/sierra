import { useQueryClient } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { RoleBadge } from "../team";
import { Button, cx, Field, Input, Toggle } from "../../core/ui";
import { rootApi } from "../../core/api";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { errorText, useAct } from "../../core/queries";
import { useToast } from "../../core/toast";
import { Panel } from "./Panel";

export function Farm() {
  const t = useT();
  const { org, orgId } = useOrg();
  const act = useAct();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: org.name, ticketPrefix: org.ticketPrefix, address: org.address ?? "", phone: org.phone ?? "", settings: org.settings });
  const [busy, setBusy] = useState(false);
  const prefixOk = /^[A-Za-z]{2,5}$/.test(f.ticketPrefix.trim());
  const save = async () => {
    setBusy(true);
    await act(async () => {
      await rootApi.patch("/api/o/:orgId", { orgId }, f);
      await qc.invalidateQueries({ queryKey: ["me"] });
    }, t("common.saved"));
    setBusy(false);
  };
  return (
    <Panel title={t("settings.farm")} text={t("settings.farmText")}>
      <form
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={t("settings.farmName")}>
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} required />
        </Field>
        <Field label={t("settings.ticketPrefix")} hint={t("settings.ticketPrefixHint", { example: `${(f.ticketPrefix || "SRA").toUpperCase()}-12` })}>
          <Input value={f.ticketPrefix} onChange={(e) => setF({ ...f, ticketPrefix: e.target.value.toUpperCase() })} maxLength={5} required autoCapitalize="characters" />
        </Field>
        <Field label={t("contacts.address")}>
          <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={300} />
        </Field>
        <Field label={t("contacts.phone")}>
          <Input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} maxLength={40} inputMode="tel" />
        </Field>
        <div className="grid grid-cols-1 gap-1 border-t border-line pt-3 sm:col-span-2">
          <p className="text-sm font-bold">{t("settings.employeeRights")}</p>
          <Toggle label={t("settings.employeesSeeAll")} hint={t("settings.employeesSeeAllHint")} checked={f.settings.employeesSeeAllTickets} onChange={(v) => setF({ ...f, settings: { ...f.settings, employeesSeeAllTickets: v } })} />
          <Toggle label={t("settings.employeesCreate")} hint={t("settings.employeesCreateHint")} checked={f.settings.employeesCreateTickets} onChange={(v) => setF({ ...f, settings: { ...f.settings, employeesCreateTickets: v } })} />
        </div>
        <div className="flex justify-end sm:col-span-2">
          <Button type="submit" variant="primary" busy={busy} disabled={!f.name.trim() || !prefixOk}>
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

export function Farms() {
  const t = useT();
  const { memberships, orgId, switchOrg } = useOrg();
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const { id } = await rootApi.post("/api/orgs", { name });
      await qc.invalidateQueries({ queryKey: ["me"] });
      setName("");
      switchOrg(id);
      toast.push(t("settings.farmCreated"));
    } catch (err) {
      toast.push(errorText(t, err), "error");
    }
    setBusy(false);
  };
  return (
    <Panel title={t("settings.farms")} text={t("settings.farmsText")}>
      <ul className="grid grid-cols-1 gap-1.5">
        {memberships.map((m) => (
          <li key={m.orgId}>
            <button type="button" onClick={() => switchOrg(m.orgId)} aria-pressed={m.orgId === orgId} className={cx("flex min-h-12 w-full items-center gap-3 rounded-control border px-3 text-left", m.orgId === orgId ? "border-primary bg-primary-soft" : "border-line hover:bg-surface-2")}>
              <span className="min-w-0 flex-1 truncate text-[0.9375rem] font-semibold">{m.orgName}</span>
              <RoleBadge role={m.role} />
              {m.orgId === orgId && <Check size={18} className="text-primary-ink" aria-hidden />}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex items-center gap-2 border-t border-line pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("settings.newFarm")} maxLength={120} aria-label={t("settings.newFarm")} />
        <Button type="submit" busy={busy} disabled={!name.trim()} icon={<Plus size={18} aria-hidden />}>
          <span className="hidden sm:inline">{t("common.add")}</span>
        </Button>
      </form>
    </Panel>
  );
}
