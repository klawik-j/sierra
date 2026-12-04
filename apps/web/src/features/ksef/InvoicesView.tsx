import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, FileWarning, PlugZap, ReceiptText, RefreshCw } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router";
import type { KsefInvoiceSummaryDto, KsefStatusDto } from "@sierra/shared";
import { Badge, Button, buttonClass, Card, Chip, cx, EmptyState, PageLoader, tapHeight } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useEconomicsSettings, useMoney } from "../economics";
import { KsefError, KsefStateBadge } from "./KsefConnection";
import { useKsefInvoices, useKsefStatus } from "./queries";

const filters = ["new", "approved", "ignored", "all"] as const;
type Filter = (typeof filters)[number];

/** The connection in one line, with "Pobierz faktury". */
function SyncBar({ status }: { status: KsefStatusDto }) {
  const t = useT();
  const fmt = useFmt();
  const { can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const blocked = status.syncing || status.state === "reconnect" || !!status.nextSyncAt;
  return (
    <Card className="mb-4 grid grid-cols-1 gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <KsefStateBadge status={status} />
          {status.environment === "test" && <Badge tone="warn">{t("ksef.env.testBadge")}</Badge>}
          <span className="text-sm text-muted">NIP {status.nip}</span>
        </div>
        <p className="mt-1 text-sm text-muted">
          {status.lastSyncAt ? t("ksef.lastSyncAt", { when: fmt.ago(status.lastSyncAt) }) : t("ksef.notYet")}
          {status.nextSyncAt && !status.syncing ? ` · ${t("ksef.nextAt", { time: fmt.dateTime(status.nextSyncAt) })}` : ""}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {status.state === "reconnect" && can("org.manage") && (
          <Link to="/settings#ksef" className={buttonClass({ variant: "primary", className: tapHeight })}>
            {t("ksef.newToken")}
          </Link>
        )}
        <Button variant="primary" busy={status.syncing} disabled={blocked} icon={<RefreshCw size={18} aria-hidden />} onClick={() => act(() => orgApi.post("/ksef/sync"), t("ksef.syncStarted"))}>
          {t("ksef.sync")}
        </Button>
      </div>
      {status.error && (
        <div className="sm:col-span-2">
          <KsefError status={status} />
          {status.state === "reconnect" && !can("org.manage") && <p className="mt-2 text-sm text-muted">{t("ksef.askOwner")}</p>}
        </div>
      )}
    </Card>
  );
}

function InvoiceRow({ inv }: { inv: KsefInvoiceSummaryDto }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const net = useEconomicsSettings().data?.costBasis === "net";
  return (
    <li>
      <Link to={`/economics/invoices/${inv.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[0.9375rem] font-bold">{inv.sellerName ?? inv.sellerNip ?? t("ksef.unknownSeller")}</span>
          <span className="block text-sm text-muted">{[inv.number, fmt.day(inv.issueDate), inv.lineCount ? t("ksef.lines", { n: inv.lineCount }) : null].filter(Boolean).join(" · ")}</span>
          <span className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
            {inv.status !== "new" && <Badge tone={inv.status === "approved" ? "primary" : "muted"}>{t(`ksef.status.${inv.status}`)}</Badge>}
            {inv.corrects && <Badge tone="info">{t("ksef.kind.KOR")}</Badge>}
            {!inv.readable && (
              <Badge tone="warn" icon={<FileWarning size={12} aria-hidden />}>
                {t("ksef.unreadable")}
              </Badge>
            )}
            {inv.currency !== "PLN" && <Badge tone="warn">{inv.currency}</Badge>}
            {inv.environment === "test" && <Badge tone="warn">{t("ksef.env.testBadge")}</Badge>}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className={cx("block font-bold tabular-nums", inv.grossAmount < 0 ? "text-primary-ink" : "text-danger")}>{inv.currency === "PLN" ? money.zl(net ? inv.netAmount : inv.grossAmount) : `${(inv.grossAmount / 100).toFixed(2)} ${inv.currency}`}</span>
          <span className="block text-xs text-muted">{t(net ? "economics.net" : "economics.gross")}</span>
        </span>
        <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
      </Link>
    </li>
  );
}

/** Ekonomika → Faktury: invoices downloaded from KSeF, waiting to become purchases and costs. */
export function InvoicesView() {
  const t = useT();
  const { can, orgId } = useOrg();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const filter: Filter = (filters as readonly string[]).includes(params.get("status") ?? "") ? (params.get("status") as Filter) : "new";
  const status = useKsefStatus();
  const invoices = useKsefInvoices(filter === "all" ? undefined : filter);
  // When a sync finishes, the list is read again: it may have brought invoices.
  const syncing = !!status.data?.syncing;
  const wasSyncing = useRef(syncing);
  useEffect(() => {
    if (wasSyncing.current && !syncing) void qc.invalidateQueries({ queryKey: ["org", orgId, "/ksef/invoices"] });
    wasSyncing.current = syncing;
  }, [syncing, qc, orgId]);
  const setFilter = (f: Filter) => {
    const next = new URLSearchParams(params);
    next.set("status", f);
    setParams(next, { replace: true });
  };
  if (!status.data || !invoices.data) return <PageLoader />;
  const s = status.data;
  if (!s.connected && !invoices.data.length && filter === "new")
    return (
      <EmptyState
        icon={<PlugZap size={22} aria-hidden />}
        title={t("ksef.notConnected")}
        text={t(can("org.manage") ? "ksef.notConnectedOwner" : "ksef.notConnectedAdmin")}
        action={
          can("org.manage") && (
            <Link to="/settings#ksef" className={buttonClass({ variant: "primary", className: tapHeight })}>
              {t("ksef.connect")}
            </Link>
          )
        }
      />
    );
  return (
    <div className="max-w-3xl">
      {s.connected && <SyncBar status={s} />}
      <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-none" role="group" aria-label={t("ksef.filter")}>
        {filters.map((f) => (
          <Chip key={f} className={tapHeight} active={filter === f} onClick={() => setFilter(f)}>
            {f === "new" ? t("ksef.filter.newCount", { n: s.inbox }) : t(`ksef.filter.${f}`)}
          </Chip>
        ))}
      </div>
      {invoices.data.length ? (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
          {invoices.data.map((inv) => (
            <InvoiceRow key={inv.id} inv={inv} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={<ReceiptText size={22} aria-hidden />} title={t(filter === "new" ? "ksef.inboxEmpty" : "ksef.listEmpty")} text={filter === "new" ? t(s.syncing ? "ksef.syncingText" : "ksef.inboxEmptyText") : undefined} />
      )}
    </div>
  );
}
