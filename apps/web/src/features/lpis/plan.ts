import { lpisFieldName, type CropCode, type CropDto, type LpisAction, type LpisImportInput, type LpisParcelDto, type LpisPreviewDto, type LpisPreviewParcelDto } from "@sierra/shared";

/*
 * The import screen's logic, without React: what each parcel of the file starts as, what the farmer's choices add up
 * to, and how the declared figures compare with Sierra's.
 */

export interface RowChoice {
  action: LpisAction;
  /** The field to link to, for `field`. */
  fieldId: string | null;
  /** The new field's name, for `create`. */
  name: string;
  crop: CropCode | null;
  /** Set the crop as the season's main crop where the field has none. */
  setCrop: boolean;
}

export type Choices = Record<string, RowChoice>;

/** Main crops of each field in the season. */
export function mainCrops(crops: readonly Pick<CropDto, "fieldId" | "season" | "role" | "crop">[], season: number) {
  const out = new Map<string, CropCode[]>();
  for (const c of crops) if (c.season === season && c.role === "main") out.set(c.fieldId, [...(out.get(c.fieldId) ?? []), c.crop]);
  return out;
}

/** Whether the parcel's crop can become the field's crop: there is one to set, and the field has none in the season yet. */
export const cropSettable = (p: Pick<LpisPreviewParcelDto, "cropName">, choice: Pick<RowChoice, "action" | "fieldId" | "crop">, main: ReadonlyMap<string, CropCode[]>) =>
  choice.action !== "skip" && !!(choice.crop || p.cropName) && !(choice.action === "field" && choice.fieldId && main.get(choice.fieldId)?.length);

/** What the screen starts with: the server's suggestion, the crop read from the declared one, and the crop set wherever it can be. */
export function initialChoices(preview: Pick<LpisPreviewDto, "parcels">, main: ReadonlyMap<string, CropCode[]>): Choices {
  const out: Choices = {};
  for (const p of preview.parcels) {
    const s = p.suggested;
    const choice: RowChoice = { action: s.action, fieldId: s.action === "field" ? s.fieldId : null, name: lpisFieldName(p.designation, p.cropName), crop: p.crop, setCrop: false };
    choice.setCrop = cropSettable(p, choice, main);
    out[p.designation] = choice;
  }
  return out;
}

/** A choice changed by the farmer; whether to set the crop follows where it can no longer be set. */
export function changeChoice(p: Pick<LpisPreviewParcelDto, "cropName">, before: RowChoice, patch: Partial<RowChoice>, main: ReadonlyMap<string, CropCode[]>): RowChoice {
  const next = { ...before, ...patch };
  const could = cropSettable(p, before, main);
  const can = cropSettable(p, next, main);
  // Newly possible (another field, a crop picked): on, as the screen starts; no longer possible: off.
  next.setCrop = can && (patch.setCrop ?? (could ? next.setCrop : true));
  return next;
}

/** Why the import cannot be sent yet: a link without a field, a new field without a name, an outline that cannot be a field. */
export function choiceProblem(p: Pick<LpisPreviewParcelDto, "geometry" | "problem">, c: RowChoice): "pickField" | "name" | "noOutline" | null {
  if (c.action === "field" && !c.fieldId) return "pickField";
  if (c.action === "create" && (!p.geometry || p.problem)) return "noOutline";
  if (c.action === "create" && !c.name.trim()) return "name";
  return null;
}

export function importInput(season: number, preview: Pick<LpisPreviewDto, "parcels">, choices: Choices): LpisImportInput {
  return {
    season,
    decisions: preview.parcels.map((p) => {
      const c = choices[p.designation]!;
      return {
        designation: p.designation,
        action: c.action,
        fieldId: c.action === "field" ? c.fieldId : null,
        name: c.action === "create" ? c.name.trim() : null,
        crop: c.crop,
        setCrop: c.action !== "skip" && c.setCrop,
      };
    }),
  };
}

export interface ImportSummary {
  link: number;
  create: number;
  skip: number;
  /** Parcels of an earlier import that go: gone from the file. */
  remove: number;
  crops: number;
  problems: number;
}

export function importSummary(preview: Pick<LpisPreviewDto, "parcels" | "removed">, choices: Choices): ImportSummary {
  const out: ImportSummary = { link: 0, create: 0, skip: 0, remove: preview.removed.length, crops: 0, problems: 0 };
  for (const p of preview.parcels) {
    const c = choices[p.designation]!;
    if (c.action === "field") out.link++;
    else if (c.action === "create") out.create++;
    else out.skip++;
    if (c.action !== "skip" && c.setCrop) out.crops++;
    if (choiceProblem(p, c)) out.problems++;
  }
  return out;
}

/** The farm's fields for the "link to" list: those the parcel lies on first, with the share of the parcel they hold. */
export function fieldOptions<F extends { id: string; name: string }>(p: Pick<LpisPreviewParcelDto, "overlaps">, fields: readonly F[]) {
  const share = new Map(p.overlaps.map((o) => [o.fieldId, o.shareOfParcel]));
  return [...fields].sort((a, b) => (share.get(b.id) ?? -1) - (share.get(a.id) ?? -1) || a.name.localeCompare(b.name, "pl")).map((f) => ({ ...f, share: share.get(f.id) ?? null }));
}

/** Declared against Sierra's area: the difference in hectares and as a share of the declared area. */
export function areaDifference(declaredHa: number | null, sierraHa: number | null) {
  if (declaredHa === null || sierraHa === null || declaredHa <= 0) return null;
  const diffHa = Math.round((sierraHa - declaredHa) * 1e4) / 1e4;
  return { diffHa, share: diffHa / declaredHa };
}

/** The declared crop differs from what Sierra has for the field (only when both are known). */
export const cropMismatch = (declared: CropCode | null, sierra: readonly CropCode[] | undefined) => !!declared && declared !== "other" && !!sierra?.length && !sierra.includes(declared);

/** A field's declared parcels of a season added up: designations, area, crops. */
export function declaredOn(parcels: readonly LpisParcelDto[], fieldId: string, season: number) {
  const mine = parcels.filter((p) => p.fieldId === fieldId && p.season === season);
  if (!mine.length) return null;
  const areas = mine.map((p) => p.declaredAreaHa);
  return {
    parcels: mine,
    designations: mine.map((p) => p.designation),
    declaredHa: areas.every((a) => a !== null) ? Math.round(areas.reduce((s, a) => s + a!, 0) * 1e4) / 1e4 : null,
    crops: [...new Set(mine.flatMap((p) => (p.crop ? [p.crop] : [])))],
  };
}

/** Seasons a field has declared parcels in, newest first. */
export const seasonsOf = (parcels: readonly LpisParcelDto[]) => [...new Set(parcels.map((p) => p.season))].sort((a, b) => b - a);
