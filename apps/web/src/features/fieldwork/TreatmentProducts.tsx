import { Plus, Search, X } from "lucide-react";
import { useState } from "react";
import { lineAmounts, type CropCode, type ProductDto, type TreatmentKind } from "@sierra/shared";
import { Button, Group, IconButton, Input } from "../../core/ui";
import { useLocale, useT, type TFn } from "../../core/i18n";
import type { PickItem } from "../../core/Pickers";
import { ProductForm, ProductPicker } from "../products";
import { StockHint } from "../stock";
import { inputNumber, parseNumber, productOrder } from "./labels";
import { LineLabel } from "./LabelChecks";

/**
 * One product in the form. The amount the user typed (`from`) is kept; the other is worked out from the area.
 * A line of a saved treatment starts as `stored`: both amounts stay exactly as recorded until the user changes one of them.
 */
export interface Line {
  key: string;
  productId: string;
  dose: string;
  quantity: string;
  from: "dose" | "quantity" | "stored";
  stored?: { dose: number; quantity: number };
}

let nextKey = 0;
export const newLine = (productId: string, init: Partial<Line> = {}): Line => ({ key: `l${nextKey++}`, productId, dose: "", quantity: "", from: "dose", ...init });

/** The other amount of a line, worked out from the one typed and the area; null when it cannot be. */
export function derived(line: Line, areaHa: number | null) {
  if (line.from === "stored") return null;
  const typed = parseNumber(line.from === "dose" ? line.dose : line.quantity);
  if (typed === null || typed <= 0 || !areaHa || areaHa <= 0) return null;
  const amounts = line.from === "dose" ? lineAmounts(typed, null, areaHa) : lineAmounts(null, typed, areaHa);
  return line.from === "dose" ? amounts.quantity : amounts.dose;
}

/** The dose per hectare a line comes to: typed, worked out from a typed total, or as recorded. */
export function lineDose(line: Line, areaHa: number | null) {
  if (line.from === "stored") return line.stored?.dose ?? parseNumber(line.dose);
  return line.from === "dose" ? parseNumber(line.dose) : derived(line, areaHa);
}

/** What the picker offers: the products in use, under a heading per kind, the kinds this work usually takes first. */
export function productChoices(products: ProductDto[], kind: TreatmentKind, t: TFn): PickItem[] {
  return productOrder(kind).flatMap((k) => products.filter((p) => !p.archived && p.kind === k).map((p) => ({ id: p.id, label: `${p.name} (${t(`unit.${p.unit}`)})`, group: t(`productKind.${k}`) })));
}

/**
 * The product lines of a treatment. `crops` and `date` are what the labels of register products are checked against:
 * the crops of the fields being treated, on the treatment's day.
 */
export function TreatmentProducts({ lines, onChange, areaHa, kind, products, crops, date, error }: { lines: Line[]; onChange: (lines: Line[]) => void; areaHa: number | null; kind: TreatmentKind; products: ProductDto[]; crops: CropCode[]; date: string; error?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false);
  const byId = new Map(products.map((p) => [p.id, p]));
  const choices = productChoices(products, kind, t);
  const add = (productId: string) => onChange([...lines, newLine(productId)]);
  const update = (key: string, patch: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <Group label={t("treatment.products")}>
      {lines.length > 0 && (
        <ul className="mb-2.5 grid grid-cols-1 gap-2">
          {lines.map((line) => {
            const product = byId.get(line.productId);
            const unit = product ? t(`unit.${product.unit}`) : "";
            const other = derived(line, areaHa);
            const shown = (which: "dose" | "quantity") => (line.from === which || line.from === "stored" ? line[which] : inputNumber(other, locale));
            return (
              <li key={line.key} className="rounded-card border border-line bg-surface-2 p-3">
                <div className="flex items-start gap-2">
                  <p className="min-w-0 flex-1 pt-1.5 text-[0.9375rem] font-bold break-words">
                    {product?.name ?? "…"}
                    <StockHint productId={line.productId} className="ml-2 inline-block" />
                  </p>
                  <IconButton label={t("treatment.removeProduct")} className="-mr-1.5 -mt-1" onClick={() => onChange(lines.filter((l) => l.key !== line.key))}>
                    <X size={18} aria-hidden />
                  </IconButton>
                </div>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <label className="grid gap-1">
                    <span className="text-xs font-semibold text-muted">
                      {t("treatment.dose")} ({unit}/ha)
                    </span>
                    <Input inputMode="decimal" value={shown("dose")} onChange={(e) => update(line.key, { dose: e.target.value, from: "dose" })} aria-label={`${product?.name ?? ""}: ${t("treatment.dose")}`} />
                  </label>
                  <label className="grid gap-1">
                    <span className="text-xs font-semibold text-muted">
                      {t("treatment.total")} ({unit})
                    </span>
                    <Input inputMode="decimal" value={shown("quantity")} onChange={(e) => update(line.key, { quantity: e.target.value, from: "quantity" })} aria-label={`${product?.name ?? ""}: ${t("treatment.total")}`} />
                  </label>
                </div>
                {product && <LineLabel product={product} crops={crops} day={date} dose={lineDose(line, areaHa)} />}
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p role="alert" className="mb-2 text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <Button icon={<Search size={17} aria-hidden />} className="justify-start" onClick={() => setPicking(true)}>
          {choices.length > 0 ? t("treatment.pickProduct") : t("register.pickFromRegister")}
        </Button>
        <Button icon={<Plus size={17} aria-hidden />} onClick={() => setAdding(true)}>
          {t("treatment.newProduct")}
        </Button>
      </div>
      {/* Mounted only while open, so every search starts empty. */}
      {picking && <ProductPicker items={choices} products={products} onClose={() => setPicking(false)} onPick={add} />}
      {adding && <ProductForm onTop kind={productOrder(kind)[0]} onClose={() => setAdding(false)} onSaved={add} />}
    </Group>
  );
}

/** What the API gets for a line: the amount typed, or both recorded amounts of an untouched line. */
export function lineBody(line: Line): { productId: string; dose?: number | null; quantity?: number | null } {
  if (line.from === "stored" && line.stored) return { productId: line.productId, ...line.stored };
  const amount = parseNumber(line.from === "quantity" ? line.quantity : line.dose);
  return line.from === "quantity" ? { productId: line.productId, quantity: amount } : { productId: line.productId, dose: amount };
}
