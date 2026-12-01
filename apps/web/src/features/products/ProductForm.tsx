import { useState } from "react";
import { productKinds, productUnits, type ProductDto, type ProductKind, type ProductUnit } from "@sierra/shared";
import { Button, Field, Input, Modal, Select, Textarea } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useFormErrors } from "../../core/validation";

const defaultUnit: Record<ProductKind, ProductUnit> = { fertilizer: "kg", plant_protection: "l", seed: "kg", other: "kg" };

/** Add or edit a product. Opened on its own, or on top of the treatment form to add one that is missing. */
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
  });
  const form = useFormErrors({ name: t("products.name"), kind: t("products.kind"), unit: t("products.unit"), registrationNo: t("products.registrationNo"), activeSubstance: t("products.activeSubstance"), notes: t("products.notes") });
  const set = (key: keyof typeof f, value: string) => {
    form.clear(key);
    setF((p) => ({ ...p, [key]: value }));
  };
  const unitLocked = !!product && product.useCount > 0;
  const ppp = f.kind === "plant_protection";

  const submit = async () => {
    if (!form.check(f.name.trim() ? {} : { name: t("invalid.required") })) return;
    const body = { ...f, registrationNo: ppp ? f.registrationNo : null };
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
        <Field label={t("products.name")} className="sm:col-span-2" error={form.of("name")}>
          <Input value={f.name} onChange={(e) => set("name", e.target.value)} placeholder={t("products.namePlaceholder")} maxLength={120} autoFocus />
        </Field>
        <Field label={t("products.kind")} error={form.of("kind")}>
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
            <Input value={f.activeSubstance} onChange={(e) => set("activeSubstance", e.target.value)} maxLength={200} />
          </Field>
        )}
        <Field label={t("products.notes")} className="sm:col-span-2" error={form.of("notes")}>
          <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} />
        </Field>
      </div>
    </Modal>
  );
}
