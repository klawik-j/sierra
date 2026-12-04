import { Link2Off, RefreshCw } from "lucide-react";
import { useState } from "react";
import { productKinds, productUnits, type ProductDto, type ProductKind, type ProductUnit, type RegisterProductDto } from "@sierra/shared";
import { Button, Field, Group, Input, Modal, Select, tapHeight, Textarea } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors } from "../../core/validation";
import { RegisterBadge } from "./RegisterParts";
import { RegisterHit, RegisterSearch } from "./RegisterSearch";

const defaultUnit: Record<ProductKind, ProductUnit> = { fertilizer: "kg", plant_protection: "l", seed: "kg", other: "kg" };

/** What a farm product takes from a register entry: everything for a new one; a product being edited keeps its name and unit. */
export function fromRegister(entry: RegisterProductDto, keep?: { name: string; unit: ProductUnit }) {
  return { name: keep?.name || entry.name, kind: "plant_protection" as const, unit: keep?.unit ?? entry.unit, registrationNo: entry.registrationNo, activeSubstance: entry.substances?.slice(0, 300) ?? "", registerId: entry.id };
}

/**
 * Add or edit a product. Opened on its own, or on top of the treatment form to add one that is missing. A plant
 * protection product is found in the official register first: picking it fills the form and links the product.
 */
export function ProductForm({ product, kind: presetKind, onClose, onSaved, onTop }: { product?: ProductDto; kind?: ProductKind; onClose: () => void; onSaved?: (id: string) => void; onTop?: boolean }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const [busy, setBusy] = useState(false);
  const startKind = product?.kind ?? presetKind ?? "plant_protection";
  const [f, setF] = useState({
    name: product?.name ?? "",
    kind: startKind,
    unit: product?.unit ?? defaultUnit[startKind],
    registrationNo: product?.registrationNo ?? "",
    activeSubstance: product?.activeSubstance ?? "",
    notes: product?.notes ?? "",
    registerId: product?.register?.id ?? null,
  });
  const [linked, setLinked] = useState<RegisterProductDto | null>(product?.register ?? null);
  const [searching, setSearching] = useState(false);
  const form = useFormErrors({ name: t("products.name"), kind: t("products.kind"), unit: t("products.unit"), registrationNo: t("products.registrationNo"), activeSubstance: t("products.activeSubstance"), notes: t("products.notes") });
  const set = (key: Exclude<keyof typeof f, "registerId">, value: string) => {
    form.clear(key);
    setF((p) => ({ ...p, [key]: value }));
  };
  const unitLocked = !!product && product.useCount > 0;
  const ppp = f.kind === "plant_protection";
  const suggestion = !linked && product?.registerSuggestion;
  const pick = (entry: RegisterProductDto) => {
    form.clear("name");
    setF((p) => ({ ...p, ...fromRegister(entry, product ? { name: p.name, unit: unitLocked ? p.unit : entry.unit } : undefined) }));
    setLinked(entry);
    setSearching(false);
  };

  const submit = async () => {
    if (!form.check(f.name.trim() ? {} : { name: t("invalid.required") })) return;
    const body = { ...f, registrationNo: ppp ? f.registrationNo : null, registerId: ppp ? f.registerId : null };
    setBusy(true);
    const result = product ? await act(() => orgApi.put("/products/:id", { id: product.id }, body), t("common.saved"), form) : await act(() => orgApi.post("/products", body), t("products.added"), form);
    setBusy(false);
    if (!result) return;
    onSaved?.(product?.id ?? (result as { id: string }).id);
    onClose();
  };

  return (
    <Modal
      open
      onTop={onTop}
      onClose={onClose}
      onSubmit={submit}
      title={product ? t("products.edit") : t("products.new")}
      size={ppp ? "lg" : "md"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={t("products.kind")} className="sm:col-span-2" error={form.of("kind")}>
          <Select
            value={f.kind}
            onChange={(e) => {
              const kind = e.target.value as ProductKind;
              setF((p) => ({ ...p, kind, unit: product ? p.unit : defaultUnit[kind] }));
            }}
          >
            {productKinds.map((k) => (
              <option key={k} value={k}>
                {t(`productKind.${k}`)}
              </option>
            ))}
          </Select>
        </Field>
        {ppp && (
          <Group label={t("register.fromRegister")} className="sm:col-span-2">
            {linked && !searching ? (
              <div className="rounded-card border border-primary/40 bg-primary-soft/40 p-3">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.9375rem] font-bold">
                  <span className="break-words">{linked.name}</span>
                  <RegisterBadge entry={linked} />
                </p>
                <p className="mt-0.5 text-sm text-muted">{[linked.kind, linked.registrationNo, linked.substances].filter(Boolean).join(" · ")}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" className={tapHeight} icon={<RefreshCw size={15} aria-hidden />} onClick={() => setSearching(true)}>
                    {t("register.change")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className={tapHeight}
                    icon={<Link2Off size={15} aria-hidden />}
                    onClick={() => {
                      setLinked(null);
                      setF((p) => ({ ...p, registerId: null }));
                    }}
                  >
                    {t("register.unlink")}
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {suggestion && (
                  <div className="mb-3 rounded-card border border-line bg-surface-2 p-1.5">
                    <p className="px-2 pt-1 text-xs font-bold uppercase tracking-wide text-muted">{t("register.suggestion")}</p>
                    <RegisterHit entry={suggestion} query="" onPick={() => pick(suggestion)} />
                  </div>
                )}
                <RegisterSearch onPick={pick} initial={searching ? "" : (product?.name ?? "")} autoFocus={!product} />
                <p className="mt-1.5 text-xs text-muted">{t("register.notInRegister")}</p>
              </>
            )}
          </Group>
        )}
        <Field label={t("products.name")} className="sm:col-span-2" error={form.of("name")}>
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={t("products.namePlaceholder")} maxLength={120} autoFocus={!ppp && !product} />
        </Field>
        <Field label={t("products.unit")} hint={t("products.unitHint")} error={form.of("unit")}>
          <Select value={f.unit} onChange={(e) => set("unit", e.target.value)} disabled={unitLocked}>
            {productUnits.map((u) => (
              <option key={u} value={u}>
                {t(`unitName.${u}`)}
              </option>
            ))}
          </Select>
        </Field>
        {ppp && (
          <Field label={t("products.registrationNo")} hint={t("products.registrationNoHint")} error={form.of("registrationNo")}>
            <Input value={f.registrationNo} onChange={(e) => set("registrationNo", e.target.value)} maxLength={40} />
          </Field>
        )}
        {f.kind !== "seed" && (
          <Field label={t("products.activeSubstance")} error={form.of("activeSubstance")}>
            <Input value={f.activeSubstance} onChange={(e) => set("activeSubstance", e.target.value)} maxLength={300} />
          </Field>
        )}
        <Field label={t("products.notes")} className="sm:col-span-2" error={form.of("notes")}>
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}
