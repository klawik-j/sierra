import { Ban, Boxes, Check, Plus, Receipt, Sparkles } from "lucide-react";
import { useState } from "react";
import { costCategories, productKinds, productUnits, sameUnitKind, type KsefLineDto, type ProductDto, type ProductUnit } from "@sierra/shared";
import { Badge, Button, Field, Input, Segmented, Select, tapHeightOptions } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useMoney } from "../economics";
import { fromRegister, ProductForm, ProductPicker } from "../products";
import { addedQuantity, choiceProblem, type LineChoice } from "./logic";

const actionIcons = { product: Boxes, cost: Receipt, ignore: Ban };

/** "4 szt. × 189,00 zł · VAT 8%": what the invoice says about the line. */
export function LineFacts({ line, quantity }: { line: KsefLineDto; quantity: number | null }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const parts = [quantity !== null ? `${fmt.number(quantity)} ${line.unit ?? ""}`.trim() : null, line.unitPrice !== null ? `× ${money.zl(Math.round(line.unitPrice * 100))}` : null].filter(Boolean).join(" ");
  return <span className="block text-sm text-muted">{[parts || null, line.vatRate ? t("ksef.vat", { rate: /^\d+$/.test(line.vatRate) ? `${line.vatRate}%` : line.vatRate }) : null].filter(Boolean).join(" · ")}</span>;
}

/** A line of an invoice in the inbox, with the choice of what it becomes: a product (and its pack size), a cost, or nothing. */
export function LineDecision({ line, amounts, choice, onChange, products, net }: { line: KsefLineDto; amounts: { quantity: number | null; netAmount: number; grossAmount: number }; choice: LineChoice; onChange: (c: LineChoice) => void; products: ProductDto[]; net: boolean }) {
  const t = useT();
  const fmt = useFmt();
  const money = useMoney();
  const { can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const product = products.find((p) => p.id === choice.productId) ?? null;
  const unit = product?.unit ?? null;
  const problem = choiceProblem(line, amounts, choice, unit);
  const added = product && choice.action === "product" ? addedQuantity(line, amounts.quantity, choice, product.unit) : null;
  const needsPack = !!product && choice.action === "product" && !addedQuantity(line, amounts.quantity, { ...choice, packSize: "", packUnit: null }, product.unit);
  const amount = net ? amounts.netAmount : amounts.grossAmount;
  const suggestion = line.suggestion;
  const register = suggestion?.register ?? null;
  const pick = (productId: string) => {
    const p = products.find((x) => x.id === productId);
    onChange({ ...choice, action: "product", productId, packUnit: choice.packUnit && p && sameUnitKind(choice.packUnit, p.unit) ? choice.packUnit : (p?.unit ?? null) });
  };
  const addRegister = async () => {
    if (!register) return;
    const res = await act(() => orgApi.post("/products", fromRegister(register)), t("products.added"));
    if (res) onChange({ ...choice, action: "product", productId: res.id, packUnit: register.unit });
  };
  const items = productKinds.flatMap((k) => products.filter((p) => !p.archived && p.kind === k).map((p) => ({ id: p.id, label: `${p.name} (${t(`unit.${p.unit}`)})`, group: t(`productKind.${k}`) })));

  return (
    <li className="grid grid-cols-1 gap-3 p-4" data-testid="ksef-line">
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block break-words font-bold">{line.description || t("ksef.noText")}</span>
          <LineFacts line={line} quantity={amounts.quantity} />
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-bold tabular-nums">{money.zl(amount)}</span>
          <span className="block text-xs text-muted">{t(net ? "economics.net" : "economics.gross")}</span>
        </span>
      </div>
      {suggestion && (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-primary-ink">
          <Sparkles size={13} aria-hidden />
          {t(`ksef.suggestion.${suggestion.source}`)}
        </p>
      )}
      <Segmented
        className={`flex ${tapHeightOptions} [&>button]:flex-1`}
        label={t("ksef.lineAction")}
        value={choice.action ?? ("" as never)}
        onChange={(action) => onChange({ ...choice, action })}
        options={(["product", "cost", "ignore"] as const).map((a) => {
          const Icon = actionIcons[a];
          return {
            value: a,
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Icon size={15} aria-hidden />
                {t(`ksef.action.${a}`)}
              </span>
            ),
          };
        })}
      />
      {choice.action === "product" && (
        <div className="grid grid-cols-1 gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button className="max-w-full" onClick={() => setPicking(true)} icon={product ? <Check size={17} aria-hidden /> : <Boxes size={17} aria-hidden />}>
              <span className="truncate">{product ? product.name : t("ksef.pickProduct")}</span>
            </Button>
            {!product && register && can("fieldwork.record") && (
              <Button variant="primary" icon={<Plus size={17} aria-hidden />} onClick={addRegister}>
                {t("ksef.addFromRegister", { name: register.name })}
              </Button>
            )}
            {!product && !register && can("fieldwork.record") && (
              <Button icon={<Plus size={17} aria-hidden />} onClick={() => setAdding(true)}>
                {t("ksef.newProduct")}
              </Button>
            )}
          </div>
          {product && needsPack && (
            <div className="grid grid-cols-[auto_minmax(0,7rem)_minmax(0,6rem)] items-end gap-2">
              <span className="pb-3 text-sm font-semibold">{t("ksef.packOne", { unit: line.unit ?? t("ksef.piece") })}</span>
              <Field label={t("ksef.packSize")}>
                <Input inputMode="decimal" value={choice.packSize} onChange={(e) => onChange({ ...choice, packSize: e.target.value })} aria-label={t("ksef.packSize")} />
              </Field>
              <Field label={t("ksef.packUnit")}>
                <Select value={choice.packUnit ?? product.unit} onChange={(e) => onChange({ ...choice, packUnit: e.target.value as ProductUnit })} aria-label={t("ksef.packUnit")}>
                  {productUnits
                    .filter((u) => sameUnitKind(u, product.unit))
                    .map((u) => (
                      <option key={u} value={u}>
                        {t(`unit.${u}`)}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
          )}
          {added && (
            <p className="text-sm">
              {t("ksef.adds", { quantity: fmt.number(added.quantity), unit: t(`unit.${added.unit}`), product: product!.name })}
              {added.quantity > 0 && <span className="text-muted"> · {money.unitPrice(amount, added.quantity)}/{t(`unit.${added.unit}`)}</span>}
            </p>
          )}
        </div>
      )}
      {choice.action === "cost" && (
        <Field label={t("economics.category")}>
          <Select value={choice.category ?? ""} onChange={(e) => onChange({ ...choice, category: (e.target.value || null) as LineChoice["category"] })}>
            <option value="">{t("ksef.pickCategory")}</option>
            {costCategories.map((c) => (
              <option key={c} value={c}>
                {t(`costKey.${c}`)}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {problem && problem !== "undecided" && problem !== "product" && <Badge tone="warn">{t(`ksef.problem.${problem}`)}</Badge>}
      {picking && <ProductPicker items={items} products={products} onClose={() => setPicking(false)} onPick={pick} />}
      {adding && <ProductForm onTop kind="plant_protection" onClose={() => setAdding(false)} onSaved={pick} />}
    </li>
  );
}
