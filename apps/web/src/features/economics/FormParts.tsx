import { useId } from "react";
import { vatRates, type CostBasis, type CropCode } from "@sierra/shared";
import { Field, Input, Segmented, Select, tapHeightOptions } from "../../core/ui";
import { useLocale, useT } from "../../core/i18n";
import { useAssets } from "../assets";
import { useContacts } from "../contacts";
import { cropName, useCrops } from "../fieldwork";
import { amountText, amountValues, typed, withVat, type AmountState } from "./amounts";
import { seasonCrops, useMoney } from "./labels";

/** Whether amounts are typed net or gross on this form; the other one follows from the VAT rate. */
export function ModeSwitch({ mode, onChange }: { mode: CostBasis; onChange: (m: CostBasis) => void }) {
  const t = useT();
  return (
    <Segmented
      className={tapHeightOptions}
      label={t("economics.entry")}
      value={mode}
      onChange={onChange}
      options={[
        { value: "net", label: t("economics.typeNet") },
        { value: "gross", label: t("economics.typeGross") },
      ]}
    />
  );
}

/** An amount with its VAT rate. Shows the other amount (gross for net, net for gross) as it will be saved. */
export function AmountInput({ label, state, onChange, mode, error }: { label: string; state: AmountState; onChange: (s: AmountState) => void; mode: CostBasis; error?: string }) {
  const t = useT();
  const { locale } = useLocale();
  const money = useMoney();
  const values = amountValues(state, mode);
  const other = values ? (mode === "net" ? values.grossAmount : values.netAmount) : null;
  const known = (vatRates as readonly string[]).includes(state.vatRate);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-2">
      <Field label={`${label} (${t(mode === "net" ? "economics.net" : "economics.gross")})`} error={error} hint={other !== null && values && values.netAmount !== values.grossAmount ? t(mode === "net" ? "economics.grossIs" : "economics.netIs", { value: money.zl(other) }) : undefined}>
        <Input inputMode="decimal" value={amountText(state, mode, locale)} onChange={(e) => onChange(typed(state, e.target.value))} placeholder="0,00" />
      </Field>
      <Field label={t("economics.vat")}>
        <Select value={state.vatRate} onChange={(e) => onChange(withVat(state, e.target.value, mode, locale))}>
          <option value="">{t("vat.none")}</option>
          {vatRates.map((r) => (
            <option key={r} value={r}>
              {t(`vat.${r}`)}
            </option>
          ))}
          {state.vatRate && !known && <option value={state.vatRate}>{state.vatRate}</option>}
        </Select>
      </Field>
    </div>
  );
}

export type TargetMode = "farm" | "field" | "crop";

export interface TargetValue {
  mode: TargetMode;
  fieldId: string;
  /** On a field: one of its crops, or null for none. */
  cropId: string | null;
  /** Across fields: the crop's code and, for `other`, its name. */
  crop: CropCode | null;
  cropName: string | null;
}

export const targetOf = (e?: { fieldId: string | null; cropId: string | null; crop: CropCode | null; cropName: string | null } | null): TargetValue =>
  e?.fieldId ? { mode: "field", fieldId: e.fieldId, cropId: e.cropId, crop: null, cropName: null } : e?.crop ? { mode: "crop", fieldId: "", cropId: null, crop: e.crop, cropName: e.cropName } : { mode: "farm", fieldId: "", cropId: null, crop: null, cropName: null };

/** The body fields of a target. */
export const targetBody = (v: TargetValue) => ({
  fieldId: v.mode === "field" ? v.fieldId || null : null,
  cropId: v.mode === "field" ? v.cropId : null,
  crop: v.mode === "crop" ? v.crop : null,
  cropName: v.mode === "crop" ? v.cropName : null,
});

/**
 * What a cost or revenue belongs to: the whole farm, a field (and one of its crops in the season), or a crop on every field
 * that grows it. `modes` limits the choice (a sale always names a crop).
 */
export function TargetPick({ value, onChange, season, modes = ["farm", "field", "crop"], keepFieldName, error }: { value: TargetValue; onChange: (v: TargetValue) => void; season: number; modes?: TargetMode[]; keepFieldName?: string | null; error?: string }) {
  const t = useT();
  const assets = useAssets();
  const crops = useCrops({ season });
  const fields = (assets.data ?? []).filter((a) => a.kind === "field");
  const own = (crops.data ?? []).filter((c) => c.fieldId === value.fieldId);
  const kinds = seasonCrops(t, crops.data ?? []);
  const cropValue = value.crop ? `${value.crop}|${value.cropName ?? ""}` : "";
  return (
    <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
      {modes.length > 1 && (
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-semibold">{t("economics.target")}</p>
          <Segmented label={t("economics.target")} value={value.mode} onChange={(mode) => onChange({ ...value, mode })} options={modes.map((m) => ({ value: m, label: t(`economics.target.${m}`) }))} className={`flex ${tapHeightOptions}`} />
        </div>
      )}
      {value.mode === "field" && (
        <>
          <Field label={t("economics.field")} error={error}>
            <Select value={value.fieldId} onChange={(e) => onChange({ ...value, fieldId: e.target.value, cropId: (crops.data ?? []).find((c) => c.fieldId === e.target.value && c.role === "main")?.id ?? null })}>
              <option value="">—</option>
              {fields.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
              {value.fieldId && !fields.some((f) => f.id === value.fieldId) && <option value={value.fieldId}>{keepFieldName ?? "—"}</option>}
            </Select>
          </Field>
          <Field label={t("economics.crop")} hint={t("economics.cropHint", { year: season })}>
            <Select value={value.cropId ?? ""} onChange={(e) => onChange({ ...value, cropId: e.target.value || null })} disabled={!value.fieldId}>
              {own.map((c) => (
                <option key={c.id} value={c.id}>
                  {cropName(t, c)}
                  {c.role === "catch" ? ` – ${t("cropRole.catch").toLowerCase()}` : ""}
                </option>
              ))}
              {value.cropId && !own.some((c) => c.id === value.cropId) && <option value={value.cropId}>{t("economics.otherSeasonCrop")}</option>}
              <option value="">{t("economics.noCrop")}</option>
            </Select>
          </Field>
        </>
      )}
      {value.mode === "crop" && (
        <Field label={t("economics.crop")} error={error} hint={kinds.length ? undefined : t("economics.noCropsInSeason", { year: season })}>
          <Select
            value={cropValue}
            onChange={(e) => {
              const k = kinds.find((x) => `${x.crop}|${x.name ?? ""}` === e.target.value);
              onChange({ ...value, crop: k?.crop ?? null, cropName: k?.name ?? null });
            }}
          >
            <option value="">—</option>
            {kinds.map((k) => (
              <option key={k.key} value={`${k.crop}|${k.name ?? ""}`}>
                {k.label}
              </option>
            ))}
            {value.crop && !kinds.some((k) => `${k.crop}|${k.name ?? ""}` === cropValue) && <option value={cropValue}>{value.crop === "other" ? (value.cropName ?? "") : t(`crop.${value.crop}`)}</option>}
          </Select>
        </Field>
      )}
    </div>
  );
}

/** How a contact is offered as a seller or buyer: the company, else the person. */
const contactLabel = (c: { name: string; company: string | null }) => c.company ?? c.name;

/** The contact a typed name means, if it matches one of the farm's contacts exactly. */
export function useContactMatch() {
  const contacts = useContacts();
  return (text: string) => {
    const name = text.trim().toLowerCase();
    return (contacts.data ?? []).find((c) => contactLabel(c).toLowerCase() === name || c.name.toLowerCase() === name)?.id ?? null;
  };
}

/** A seller or buyer: free text as the document names it, with the farm's contacts offered. */
export function CounterpartyInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const contacts = useContacts();
  const listId = useId();
  return (
    <Field label={label}>
      <Input value={value} onChange={(e) => onChange(e.target.value)} list={listId} maxLength={200} autoComplete="off" />
      <datalist id={listId}>
        {(contacts.data ?? []).map((c) => (
          <option key={c.id} value={contactLabel(c)} />
        ))}
      </datalist>
    </Field>
  );
}
