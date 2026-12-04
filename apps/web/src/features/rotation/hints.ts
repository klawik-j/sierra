import { hintLevel, type RotationHint } from "@sierra/shared";
import type { TFn } from "../../core/i18n";
import { cropName } from "../fieldwork";

/** What a hint is about, in a line: "Rzepak ozimy za wcześnie po sobie". */
export function hintTitle(t: TFn, h: RotationHint) {
  switch (h.kind) {
    case "break":
      return t("rotation.hint.break", { crop: cropName(t, h) });
    case "beet_after_rapeseed":
      return t("rotation.hint.beet");
    case "repeat":
      return t("rotation.hint.repeat", { crop: cropName(t, h), n: h.run });
    case "gaec_repeat":
      return t("rotation.hint.gaecRepeat", { crop: cropName(t, h), n: h.run });
  }
}

/** Why it matters and where the rule comes from, in words a farmer reads. */
export function hintText(t: TFn, h: RotationHint) {
  switch (h.kind) {
    case "break":
      return t("rotation.hint.breakText", { crop: cropName(t, h), season: h.previous, n: h.minBreak });
    case "beet_after_rapeseed":
      return t("rotation.hint.beetText", { season: h.previous });
    case "repeat":
      return t("rotation.hint.repeatText");
    case "gaec_repeat":
      return t("rotation.hint.gaecRepeatText");
  }
}

/** Warnings first, then by season and field name. */
export function sortHints(hints: readonly RotationHint[], fieldName: (id: string) => string) {
  return [...hints].sort((a, b) => Number(hintLevel(a) !== "warn") - Number(hintLevel(b) !== "warn") || a.season - b.season || fieldName(a.fieldId).localeCompare(fieldName(b.fieldId)));
}

/** Hints by field and season, for the grid's cells. */
export function hintsByCell(hints: readonly RotationHint[]) {
  const map = new Map<string, RotationHint[]>();
  for (const h of hints) map.set(`${h.fieldId}:${h.season}`, [...(map.get(`${h.fieldId}:${h.season}`) ?? []), h]);
  return map;
}
