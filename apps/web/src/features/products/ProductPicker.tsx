import { Search } from "lucide-react";
import { useState } from "react";
import type { ProductDto, RegisterProductDto } from "@sierra/shared";
import { Input, Modal } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { StockHint } from "../stock";
import type { PickItem } from "../../core/Pickers";
import { fromRegister } from "./ProductForm";
import { Highlight, RegisterNote } from "./RegisterParts";
import { RegisterResults } from "./RegisterSearch";

/**
 * Picks a product for a treatment: the farm's own list (grouped as `items` says) filtered by the typed text, and below
 * it the official register, so a product the farm has not used yet is added to its list and picked in one tap.
 */
export function ProductPicker({ items, products, onPick, onClose }: { items: PickItem[]; products: ProductDto[]; onPick: (productId: string) => void; onClose: () => void }) {
  const t = useT();
  const { can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((i) => `${i.label} ${i.sub ?? ""}`.toLowerCase().includes(q)) : items;
  // A register product the farm already has is picked from its list, not added twice.
  const onList = new Map(products.filter((p) => !p.archived && p.register).map((p) => [p.register!.id, p.id]));
  const pick = (id: string) => {
    onPick(id);
    onClose();
  };
  const pickRegister = async (entry: RegisterProductDto) => {
    const existing = onList.get(entry.id);
    if (existing) return pick(existing);
    if (busy) return;
    setBusy(true);
    const result = await act(() => orgApi.post("/products", fromRegister(entry)), t("products.added"));
    setBusy(false);
    if (result) pick(result.id);
  };
  let lastGroup: string | undefined;
  return (
    <Modal open onClose={onClose} title={t("treatment.addProduct")} size="lg">
      <div className="relative mb-3">
        <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("register.pickerPlaceholder")} className="pl-10" aria-label={t("common.search")} />
      </div>
      {!shown.length && <p className="py-3 text-sm text-muted">{q ? t("common.nothingFound") : t("register.listEmpty")}</p>}
      <ul className="-mx-2" aria-label={t("register.farmList")}>
        {shown.map((item) => {
          const heading = item.group !== lastGroup ? item.group : undefined;
          lastGroup = item.group;
          return (
            <li key={item.id}>
              {heading && <p className="px-2 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-muted">{heading}</p>}
              <button type="button" role="radio" aria-checked={false} aria-label={item.label} onClick={() => pick(item.id)} className="flex min-h-12 w-full items-center rounded-control px-2 py-1.5 text-left text-[0.9375rem] font-semibold transition-colors duration-150 hover:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <Highlight text={item.label} query={query} />
                </span>
                <StockHint productId={item.id} className="ml-3 shrink-0" />
              </button>
            </li>
          );
        })}
      </ul>
      {q.length >= 2 && can("fieldwork.record") && (
        <section className="mt-4 border-t border-line pt-3" aria-busy={busy}>
          <h3 className="text-xs font-bold uppercase tracking-wide text-muted">{t("register.inRegister")}</h3>
          <p className="mb-1 text-xs text-muted">{t("register.addHint")}</p>
          <RegisterResults query={query} onPick={pickRegister} note={(e) => (onList.has(e.id) ? t("register.onList") : undefined)} />
          <RegisterNote className="mt-2" />
        </section>
      )}
    </Modal>
  );
}
