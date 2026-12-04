import { ArrowLeft, Ban, CheckCheck, Download, FileWarning, RotateCcw, Undo2 } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { KsefInvoiceDto, KsefLineDto } from "@sierra/shared";
import { Badge, Button, buttonClass, Card, EmptyState, PageHeader, PageLoader, Section, tapHeight, Toggle } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { download, useEconomicsSettings, useMoney } from "../economics";
import { useProducts } from "../products";
import { LineDecision, LineFacts } from "./LineDecision";
import { choiceProblem, decidableLines, initialChoices, lineAmounts, toDecisions, type Choices } from "./logic";
import { useKsefInvoice } from "./queries";

const listClass = "divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise";

/** What an approved line became. */
function Outcome({ line }: { line: KsefLineDto }) {
  const t = useT();
  const fmt = useFmt();
  if (line.action === "product") return <Badge tone="primary">{[line.productName ?? t("ksef.productGone"), line.packSize ? t("ksef.packOf", { size: fmt.number(line.packSize), unit: t(`unit.${line.packUnit ?? "l"}`) }) : null].filter(Boolean).join(" · ")}</Badge>;
  if (line.action === "cost") return <Badge tone="info">{t(`costKey.${line.costCategory ?? "other"}`)}</Badge>;
  if (line.action === "ignore") return <Badge tone="muted">{t("ksef.action.ignore")}</Badge>;
  return null;
}

/** The decided or read-only lines of an invoice. */
function Lines({ inv, net }: { inv: KsefInvoiceDto; net: boolean }) {
  const t = useT();
  const money = useMoney();
  return (
    <ul className={listClass}>
      {inv.lines.map((l) => (
        <li key={l.id} className="flex items-start gap-3 p-4">
          <span className="min-w-0 flex-1">
            <span className="block break-words font-bold">{l.description || t("ksef.noText")}</span>
            <LineFacts line={l} quantity={l.quantity} />
            {l.before && <Badge tone="muted" className="mt-1">{t("ksef.before")}</Badge>}
            {inv.status === "approved" && !inv.correction && (
              <span className="mt-1 block">
                <Outcome line={l} />
              </span>
            )}
          </span>
          <span className="shrink-0 font-bold tabular-nums">{money.zl(net ? l.netAmount : l.grossAmount)}</span>
        </li>
      ))}
    </ul>
  );
}

function CorrectionCard({ inv }: { inv: KsefInvoiceDto }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const c = inv.correction!;
  return (
    <Section title={t("ksef.correction")}>
      <Card className="grid gap-2 p-4 text-sm">
        {inv.correctionReason && <p>{t("ksef.correctionReason", { reason: inv.correctionReason })}</p>}
        {c.original ? (
          <p>
            {t("ksef.corrects")}{" "}
            <Link to={`/economics/invoices/${c.original.id}`} className="font-semibold text-primary-ink underline">
              {c.original.number}
            </Link>{" "}
            · {t(`ksef.status.${c.original.status}`)}
          </p>
        ) : (
          <p className="font-semibold text-warn">{t("ksef.originalMissing", { number: inv.corrects ?? "?" })}</p>
        )}
        {c.changes.length > 0 && (
          <ul className="grid gap-1">
            {c.changes.map((ch) => (
              <li key={ch.lineId}>
                <span className="font-semibold">{ch.description}</span>: {ch.quantity ? `${ch.quantity > 0 ? "+" : ""}${fmt.number(ch.quantity)} ${ch.unit ?? ""}, ` : ""}
                {money.zl(ch.netAmount)} {t("economics.net")} → {ch.action ? t(`ksef.applies.${ch.action}`) : t("ksef.applies.none")}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Section>
  );
}

function Decide({ inv, net }: { inv: KsefInvoiceDto; net: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const orgApi = useOrgApi();
  const act = useAct();
  const products = useProducts();
  const [choices, setChoices] = useState<Choices>(() => initialChoices(inv, locale));
  const [remember, setRemember] = useState(true);
  const [busy, setBusy] = useState(false);
  const lines = useMemo(() => decidableLines(inv), [inv]);
  const all = products.data ?? [];
  const unitOf = (id: string | null) => all.find((p) => p.id === id)?.unit ?? null;
  const open = lines.filter((l) => choiceProblem(l, lineAmounts(inv, l), choices[l.id], unitOf(choices[l.id]?.productId ?? null))).length;
  const waiting = !!inv.correction && inv.correction.original?.status !== "approved";
  const approve = async () => {
    setBusy(true);
    await act(() => orgApi.post("/ksef/invoices/:id/approve", { id: inv.id }, { lines: toDecisions(lines, choices, unitOf), contactId: inv.contactId, remember }), t("ksef.approved"));
    setBusy(false);
  };
  return (
    <>
      {lines.length > 0 && (
        <Section title={inv.correction ? t("ksef.newItems") : t("ksef.decideLines")} count={lines.length}>
          <ul className={listClass}>
            {lines.map((l) => (
              <LineDecision key={l.id} line={l} amounts={lineAmounts(inv, l)} choice={choices[l.id]!} onChange={(c) => setChoices({ ...choices, [l.id]: c })} products={all} net={net} />
            ))}
          </ul>
          <div className="mt-3">
            <Toggle checked={remember} onChange={setRemember} label={t("ksef.remember")} hint={t("ksef.rememberHint")} />
          </div>
        </Section>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-2 lg:sticky lg:bottom-0 lg:z-10 lg:rounded-card lg:border lg:border-line lg:bg-bg/95 lg:px-4 lg:py-3 lg:backdrop-blur">
        <p className="min-w-full flex-1 text-sm font-semibold text-muted sm:min-w-0">{waiting ? t("ksef.waitOriginal") : open ? t("ksef.open", { n: open }) : t("ksef.ready")}</p>
        <Button icon={<Ban size={18} aria-hidden />} onClick={() => act(() => orgApi.post("/ksef/invoices/:id/ignore", { id: inv.id }), t("ksef.ignored"))}>
          {t("ksef.ignore")}
        </Button>
        <Button variant="primary" busy={busy} disabled={open > 0 || waiting} icon={<CheckCheck size={18} aria-hidden />} onClick={approve}>
          {t("ksef.approve")}
        </Button>
      </div>
    </>
  );
}

/** `/economics/invoices/:id`: one invoice from KSeF; its lines become purchases of products, costs, or nothing. */
export function InvoicePage() {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const navigate = useNavigate();
  const { can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const { id = "" } = useParams();
  const invoice = useKsefInvoice(id);
  const net = useEconomicsSettings().data?.costBasis === "net";
  const back = (
    <Link to="/economics?view=invoices" className="-ml-1 mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-control px-1 text-sm font-bold text-muted hover:text-fg max-lg:min-h-tap">
      <ArrowLeft size={17} aria-hidden />
      {t("ksef.invoices")}
    </Link>
  );
  if (!can("economics.manage")) return <EmptyState title={t("economics.noAccess")} text={t("economics.noAccessText")} />;
  if (invoice.isError)
    return (
      <div className="max-w-3xl">
        {back}
        <EmptyState title={t("ksef.notFound")} />
      </div>
    );
  if (!invoice.data) return <PageLoader />;
  const inv = invoice.data;
  const xml = async () => {
    const res = await act(() => orgApi.get("/ksef/invoices/:id/xml", { id: inv.id }));
    if (res) download(res.fileName, res.xml, "application/xml");
  };
  const facts: [string, string | null][] = [
    [t("ksef.seller"), [inv.sellerName, inv.sellerNip ? `NIP ${inv.sellerNip}` : null].filter(Boolean).join(", ")],
    [t("ksef.issueDate"), fmt.day(inv.issueDate)],
    [t("ksef.deliveryDate"), inv.deliveryDate ? fmt.day(inv.deliveryDate) : null],
    [t("ksef.ksefNumber"), inv.ksefNumber],
    [t("ksef.netTotal"), inv.currency === "PLN" ? money.zl(inv.netAmount) : null],
    [t("ksef.vatTotal"), inv.currency === "PLN" ? money.zl(inv.vatAmount) : null],
    [t("ksef.grossTotal"), inv.currency === "PLN" ? money.zl(inv.grossAmount) : `${(inv.grossAmount / 100).toFixed(2)} ${inv.currency}`],
    [t("ksef.buyer"), [inv.buyerName, inv.buyerNip ? `NIP ${inv.buyerNip}` : null].filter(Boolean).join(", ") || null],
  ];
  const canApprove = inv.status === "new" && inv.readable && inv.currency === "PLN";
  const reopenable = inv.status === "ignored" || (inv.status === "approved" && !inv.correction && !inv.correctedBy.some((c) => c.status === "approved"));
  return (
    <div className="max-w-3xl pb-4">
      {back}
      <PageHeader
        title={inv.sellerName ?? inv.sellerNip ?? t("ksef.unknownSeller")}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span>{inv.number}</span>
            <Badge tone={inv.status === "approved" ? "primary" : inv.status === "ignored" ? "muted" : "info"}>{t(`ksef.status.${inv.status}`)}</Badge>
            {inv.kind !== "VAT" && <Badge tone="info">{t(`ksef.kind.${inv.kind}`)}</Badge>}
            {inv.environment === "test" && <Badge tone="warn">{t("ksef.env.testBadge")}</Badge>}
          </span>
        }
        actions={
          <Button icon={<Download size={18} aria-hidden />} onClick={xml}>
            {t("ksef.xml")}
          </Button>
        }
      />
      <div className="grid grid-cols-1 gap-6">
        <Card className="p-4">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
            {facts
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="text-muted">{k}</dt>
                  <dd className="min-w-0 break-words font-semibold tabular-nums">{v}</dd>
                </Fragment>
              ))}
          </dl>
        </Card>
        {!inv.readable && (
          <Card className="flex gap-3 p-4 text-sm">
            <FileWarning size={20} className="shrink-0 text-warn" aria-hidden />
            <span>
              <span className="block font-semibold">{t("ksef.unreadableText")}</span>
              <span className="block text-muted">{inv.readError}</span>
            </span>
          </Card>
        )}
        {inv.currency !== "PLN" && inv.status === "new" && <p className="text-sm font-semibold text-warn">{t("err.ksef_currency")}</p>}
        {inv.correction && <CorrectionCard inv={inv} />}
        {inv.correctedBy.length > 0 && (
          <p className="text-sm">
            {t("ksef.correctedBy")}{" "}
            {inv.correctedBy.map((c, i) => (
              <Fragment key={c.id}>
                {i > 0 && ", "}
                <Link to={`/economics/invoices/${c.id}`} className="font-semibold text-primary-ink underline">
                  {c.number}
                </Link>{" "}
                ({t(`ksef.status.${c.status}`)})
              </Fragment>
            ))}
          </p>
        )}
        {canApprove ? (
          <>
            {inv.correction && inv.lines.length > 0 && (
              <Section title={t("ksef.lines.title")}>
                <Lines inv={inv} net={net} />
              </Section>
            )}
            <Decide key={inv.id} inv={inv} net={net} />
          </>
        ) : (
          <>
            {inv.lines.length > 0 && (
              <Section title={t("ksef.lines.title")} count={inv.lines.length}>
                <Lines inv={inv} net={net} />
              </Section>
            )}
            {inv.status === "approved" && (
              <div className="flex flex-wrap gap-2">
                {inv.purchaseId && (
                  <Link to="/economics?view=purchases" className={buttonClass({ className: tapHeight })}>
                    {t("ksef.seePurchase")}
                  </Link>
                )}
                {inv.costIds.length > 0 && (
                  <Link to="/economics?view=costs" className={buttonClass({ className: tapHeight })}>
                    {t("ksef.seeCosts", { n: inv.costIds.length })}
                  </Link>
                )}
              </div>
            )}
            {inv.status === "new" && (
              <div className="flex justify-end">
                <Button icon={<Ban size={18} aria-hidden />} onClick={() => act(() => orgApi.post("/ksef/invoices/:id/ignore", { id: inv.id }), t("ksef.ignored"))}>
                  {t("ksef.ignore")}
                </Button>
              </div>
            )}
            {reopenable && (
              <div>
                <Button
                  icon={inv.status === "approved" ? <Undo2 size={18} aria-hidden /> : <RotateCcw size={18} aria-hidden />}
                  onClick={async () => {
                    if (await act(() => orgApi.post("/ksef/invoices/:id/reopen", { id: inv.id }), t("ksef.reopened"))) navigate(`/economics/invoices/${inv.id}`, { replace: true });
                  }}
                >
                  {inv.status === "approved" ? t("ksef.undo") : t("ksef.restore")}
                </Button>
                {inv.status === "approved" && <p className="mt-1.5 text-sm text-muted">{t("ksef.undoHint")}</p>}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
