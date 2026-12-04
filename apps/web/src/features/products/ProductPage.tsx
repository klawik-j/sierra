import { ArrowLeft, Archive, Link2, Pencil } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { usesForCrop, workSeason, type CropCode, type ProductDto, type RegisterProductDto } from "@sierra/shared";
import { Badge, Button, Card, Chip, EmptyState, PageHeader, PageLoader, Section, Spinner, tapHeight } from "../../core/ui";
import { useForms } from "../../core/forms";
import { todayStr } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi, useOrgQuery } from "../../core/queries";
import { ProductStock } from "../stock";
import { fromRegister } from "./ProductForm";
import { useProducts, useRegisterEntry } from "./queries";
import { LabelUses, RegisterBadge, RegisterFacts, RegisterNote } from "./RegisterParts";
import { RegisterHit } from "./RegisterSearch";

/** A product of the farm: what it is, and for a plant protection product its entry in the register and its label. */
export function ProductPage() {
  const t = useT();
  const { productId } = useParams();
  const { can } = useOrg();
  const forms = useForms();
  const products = useProducts();
  const product = products.data?.find((p) => p.id === productId);
  if (!products.data) return <PageLoader />;
  if (!product) return <EmptyState title={t("products.notFound")} action={<Link to="/products">{t("nav.products")}</Link>} />;
  const manage = can("fieldwork.manage");
  const facts: [string, string | null][] = [
    [t("products.kind"), t(`productKind.${product.kind}`)],
    [t("products.unit"), t(`unitName.${product.unit}`)],
    // A linked product's number and substances are in the register's card below, unless the farm wrote them otherwise.
    [t("products.registrationNo"), product.registrationNo !== product.register?.registrationNo ? product.registrationNo : null],
    [t("products.activeSubstance"), product.activeSubstance !== product.register?.substances ? product.activeSubstance : null],
    [t("products.usedIn"), product.useCount ? t("products.used", { n: product.useCount }) : t("products.notUsed")],
    [t("products.notes"), product.notes],
  ];
  return (
    <div className="max-w-3xl">
      <Link to="/products" className="-ml-1 mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-control px-1 text-sm font-bold text-muted hover:text-fg max-lg:min-h-tap">
        <ArrowLeft size={17} aria-hidden />
        {t("nav.products")}
      </Link>
      <PageHeader
        title={product.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {product.register && <RegisterBadge entry={product.register} />}
            {product.archived && (
              <Badge tone="muted" icon={<Archive size={12} aria-hidden />}>
                {t("products.archived")}
              </Badge>
            )}
          </span>
        }
        actions={
          manage &&
          !product.archived && (
            <Button icon={<Pencil size={17} aria-hidden />} onClick={() => forms.open({ kind: "product", product })}>
              {t("common.edit")}
            </Button>
          )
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
                  <dd className="min-w-0 break-words font-semibold">{v}</dd>
                </Fragment>
              ))}
          </dl>
        </Card>
        <ProductStock productId={product.id} />
        {product.register ? <RegisterSection entry={product.register} /> : product.kind === "plant_protection" && <Unlinked product={product} manage={manage && !product.archived} />}
      </div>
    </div>
  );
}

/** The register's entry and the label's uses, filtered by the farm's crops of this season. */
function RegisterSection({ entry }: { entry: RegisterProductDto }) {
  const t = useT();
  const full = useRegisterEntry(entry.id);
  const crops = useOrgQuery("/crops", [{ season: String(workSeason(todayStr())) }]);
  const farmCrops = useMemo(() => [...new Set((crops.data ?? []).map((c) => c.crop))].filter((c) => c !== "other" && c !== "catch_crop"), [crops.data]);
  const [crop, setCrop] = useState<CropCode | "all">("all");
  const uses = full.data?.uses ?? [];
  const shown = crop === "all" ? uses : (usesForCrop(uses, crop) ?? []);
  return (
    <>
      <Section title={t("register.title")}>
        <Card className="p-4">
          <RegisterFacts entry={entry} />
          <RegisterNote className="mt-3" />
        </Card>
      </Section>
      <Section title={t("register.uses")} count={uses.length}>
        {!full.data ? (
          <Spinner className="mx-auto my-6 block" />
        ) : (
          <>
            {farmCrops.length > 0 && (
              <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-none" role="group" aria-label={t("register.byCrop")}>
                <Chip className={tapHeight} active={crop === "all"} onClick={() => setCrop("all")}>
                  {t("register.allUses", { n: uses.length })}
                </Chip>
                {farmCrops.map((c) => (
                  <Chip key={c} className={tapHeight} active={crop === c} onClick={() => setCrop(c)}>
                    {t(`crop.${c}`)} ({usesForCrop(uses, c)?.length ?? 0})
                  </Chip>
                ))}
              </div>
            )}
            {crop !== "all" && !shown.length ? <p className="text-sm font-semibold text-danger">{t("register.notForCrop", { crop: t(`crop.${crop}`) })}</p> : <LabelUses uses={shown} wide />}
          </>
        )}
      </Section>
    </>
  );
}

/** A plant protection product not linked yet: the entry that looks like it, one tap to link; or the form to find one. */
function Unlinked({ product, manage }: { product: ProductDto; manage: boolean }) {
  const t = useT();
  const forms = useForms();
  const orgApi = useOrgApi();
  const act = useAct();
  const link = (entry: RegisterProductDto) =>
    act(
      () => orgApi.put("/products/:id", { id: product.id }, { ...fromRegister(entry, { name: product.name, unit: product.unit }), notes: product.notes }),
      t("register.linked"),
    );
  return (
    <Section title={t("register.title")}>
      <Card className="p-4">
        <p className="text-sm text-muted">{t("register.unlinkedText")}</p>
        {product.registerSuggestion && (
          <div className="mt-3 rounded-card border border-line bg-surface-2 p-1.5">
            <p className="px-2 pt-1 text-xs font-bold uppercase tracking-wide text-muted">{t("register.suggestion")}</p>
            <RegisterHit entry={product.registerSuggestion} query="" />
            {manage && (
              <Button variant="primary" size="sm" className={`m-2 ${tapHeight}`} icon={<Link2 size={15} aria-hidden />} onClick={() => link(product.registerSuggestion!)}>
                {t("register.link")}
              </Button>
            )}
          </div>
        )}
        {manage && !product.registerSuggestion && (
          <Button className="mt-3" icon={<Link2 size={16} aria-hidden />} onClick={() => forms.open({ kind: "product", product })}>
            {t("register.findInRegister")}
          </Button>
        )}
      </Card>
    </Section>
  );
}
