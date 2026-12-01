import { suggestCrop, workSeason, type CropDto, type TreatmentKind } from "@sierra/shared";
import { Field, Select } from "../../core/ui";
import { useT } from "../../core/i18n";
import { cropName } from "./labels";

/** What a record is attached to: a crop, or no crop in a given season. Encoded for a <select> as the crop id or `none:2027`. */
export interface CropPickValue {
  cropId: string | null;
  season: number;
}

const encode = (v: CropPickValue) => v.cropId ?? `none:${v.season}`;

/** The crop most likely meant for work of this kind on this day, or no crop in the season it most likely belongs to. */
export function suggestedPick(crops: CropDto[], date: string, kind: TreatmentKind): CropPickValue {
  const crop = suggestCrop(crops, date, kind);
  return crop ? { cropId: crop.id, season: crop.season } : { cropId: null, season: workSeason(date, kind) };
}

/**
 * Picks the crop of the field a record belongs to. Offers the crops of the seasons around the day (this year's and next
 * year's harvest), so autumn work on a winter crop lands on next year's season; "no crop" is offered for both seasons too.
 */
export function CropPick({ crops, date, value, onChange, label, hint, error }: { crops: CropDto[]; date: string; value: CropPickValue; onChange: (v: CropPickValue) => void; label?: string; hint?: string; error?: string }) {
  const t = useT();
  const year = Number(date.slice(0, 4)) || value.season;
  const seasons = [...new Set([year + 1, year, value.season])].sort((a, b) => b - a);
  const options = crops.filter((c) => seasons.includes(c.season) || c.id === value.cropId).sort((a, b) => b.season - a.season || Number(a.role !== "main") - Number(b.role !== "main"));
  return (
    <Field label={label ?? t("treatment.crop")} hint={hint} error={error}>
      <Select
        value={encode(value)}
        onChange={(e) => {
          const v = e.target.value;
          if (v.startsWith("none:")) return onChange({ cropId: null, season: Number(v.slice(5)) });
          const crop = crops.find((c) => c.id === v);
          if (crop) onChange({ cropId: crop.id, season: crop.season });
        }}
      >
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {`${cropName(t, c)}${c.role === "catch" ? ` – ${t("cropRole.catch").toLowerCase()}` : ""} · ${t("fieldwork.season", { year: c.season })}`}
          </option>
        ))}
        {seasons.map((s) => (
          <option key={s} value={`none:${s}`}>
            {t("treatment.noCrop", { year: s })}
          </option>
        ))}
      </Select>
    </Field>
  );
}
