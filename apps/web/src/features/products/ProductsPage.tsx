import { Archive, Boxes, ChevronRight, FlaskConical, Link2, Pencil, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { productKinds, type ProductDto, type ProductKind } from "@sierra/shared";
import { Badge, Button, Chip, cx, EmptyState, IconButton, PageHeader, PageLoader, Section, tapHeight, useConfirm } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useToast } from "../../core/toast";
import { StockHint } from "../stock";
import { useProducts } from "./queries";
import { RegisterBadge, RegisterNote } from "./RegisterParts";

/** The farm's own list of what it applies to fields. */
export function ProductsPage() {
  const t = useT();
  const { can } = useOrg();
  const forms = useForms();
  const products = useProducts();
  const [kind, setKind] = useState<ProductKind | "all">("all");
  const manage = can("fieldwork.manage");
  const canAdd = can("fieldwork.record");

  const live = useMemo(() => (products.data ?? []).filter((p) => !p.archived), [products.data]);
  const archived = useMemo(() => (products.data ?? []).filter((p) => p.archived), [products.data]);
  const shown = kind === "all" ? live : live.filter((p) => p.kind === kind);
  const add = () => forms.open({ kind: "product" });
  const navigate = useNavigate();

  return (
    <>
      <PageHeader
        title={t("nav.products")}
        subtitle={t("products.subtitle")}
        actions={
          <>
            <Button icon={<Boxes size={18} aria-hidden />} onClick={() => navigate("/stock")}>
              {t("nav.stock")}
            </Button>
            {canAdd && (
              <Button variant="primary" icon={<Plus size={19} strokeWidth={2.5} aria-hidden />} onClick={add}>
                {t("products.new")}
              </Button>
            )}
          </>
        }
      />
      {!products.data ? (
        <PageLoader />
      ) : live.length === 0 && archived.length === 0 ? (
        <EmptyState icon={<FlaskConical size={22} aria-hidden />} title={t("products.empty")} text={t("products.emptyText")} action={canAdd && <Button onClick={add}>{t("products.new")}</Button>} />
      ) : (
        <div className="grid max-w-3xl grid-cols-1 gap-6">
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-none">
            <Chip className={cx(tapHeight, "min-w-tap justify-center")} active={kind === "all"} onClick={() => setKind("all")}>
              {t("common.all")}
            </Chip>
            {productKinds.map((k) => (
              <Chip key={k} className={tapHeight} active={kind === k} onClick={() => setKind(k)}>
                {t(`productKind.${k}`)}
              </Chip>
            ))}
          </div>
          <ProductList products={shown} manage={manage} />
          <RegisterNote className="-mt-3" />
          {archived.length > 0 && (
            <Section title={t("products.archived")} count={archived.length}>
              <p className="mb-2.5 text-sm text-muted">{t("products.archivedHint")}</p>
              <ProductList products={archived} manage={false} />
            </Section>
          )}
        </div>
      )}
    </>
  );
}

function ProductList({ products, manage }: { products: ProductDto[]; manage: boolean }) {
  const t = useT();
  const forms = useForms();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const toast = useToast();
  if (!products.length) return <p className="text-sm text-muted">{t("common.nothingFound")}</p>;
  const remove = async (p: ProductDto) => {
    if (!(await confirm({ title: t("products.deleteTitle"), message: t("products.deleteText", { name: p.name }), confirmLabel: t("common.delete"), danger: true }))) return;
    const result = await act(() => orgApi.del("/products/:id", { id: p.id }));
    if (result) toast.push(t(result.archived ? "products.archivedMsg" : "products.deletedMsg"));
  };
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
      {products.map((p) => (
        <li key={p.id} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
          <Link to={`/products/${p.id}`} className="group min-w-0 flex-1 rounded-control">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] font-bold">
              <span className="break-words group-hover:underline">{p.name}</span>
              {p.register && <RegisterBadge entry={p.register} />}
              {!p.register && p.registerSuggestion && (
                <Badge tone="info" icon={<Link2 size={12} aria-hidden />}>
                  {t("register.canLink")}
                </Badge>
              )}
              {p.archived && (
                <Badge tone="muted" icon={<Archive size={12} aria-hidden />}>
                  {t("products.archived")}
                </Badge>
              )}
            </p>
            <p className="text-sm text-muted">
              {[t(`productKind.${p.kind}`), t(`unitName.${p.unit}`), p.registrationNo, p.activeSubstance, p.useCount ? t("products.used", { n: p.useCount }) : null].filter(Boolean).join(" · ")}
            </p>
            <StockHint productId={p.id} className="text-sm" />
          </Link>
          {!manage && <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />}
          {manage && (
            <>
              <IconButton label={t("common.edit")} onClick={() => forms.open({ kind: "product", product: p })}>
                <Pencil size={18} aria-hidden />
              </IconButton>
              <IconButton label={t("common.delete")} onClick={() => remove(p)}>
                <Trash2 size={18} aria-hidden />
              </IconButton>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
