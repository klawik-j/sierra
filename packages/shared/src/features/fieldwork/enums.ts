/**
 * Crops a farm can grow. A fixed list keeps "per crop" reports stable and translatable; anything else is `other`
 * with a name of the farm's own. Winter and spring forms are separate crops: they are sown in different years.
 */
export const cropCodes = [
  "winter_wheat",
  "spring_wheat",
  "winter_barley",
  "spring_barley",
  "winter_triticale",
  "spring_triticale",
  "winter_rye",
  "oats",
  "cereal_mix",
  "winter_rapeseed",
  "spring_rapeseed",
  "grain_maize",
  "silage_maize",
  "sugar_beet",
  "potatoes",
  "peas",
  "faba_bean",
  "lupin",
  "soybean",
  "sunflower",
  "buckwheat",
  "grass",
  "clover",
  "alfalfa",
  "catch_crop",
  "fallow",
  "other",
] as const;

export type CropCode = (typeof cropCodes)[number];

/** Sown in autumn and harvested the next summer: their autumn work belongs to the next season. */
export const winterCrops: readonly CropCode[] = ["winter_wheat", "winter_barley", "winter_triticale", "winter_rye", "winter_rapeseed"];

/** The crop the season is about, or a catch crop (poplon, międzyplon) grown before or after it. */
export const cropRoles = ["main", "catch"] as const;

export type CropRole = (typeof cropRoles)[number];

export const treatmentKinds = ["tillage", "sowing", "fertilizing", "spraying", "harvest", "other"] as const;

export type TreatmentKind = (typeof treatmentKinds)[number];

/**
 * A treatment is planned (work to do, on a day that may be ahead, nobody has done it yet) or done (the record of
 * work done). Only done treatments count: in economics, in the plant protection record and in a field's history of work.
 */
export const treatmentStatuses = ["planned", "done"] as const;

export type TreatmentStatus = (typeof treatmentStatuses)[number];

/** `dt` is a decitonne (100 kg, kwintal); `pcs` counts pieces such as bales. */
export const yieldUnits = ["t", "dt", "kg", "pcs"] as const;

export type YieldUnit = (typeof yieldUnits)[number];

/** What was harvested: the crop itself (grain, roots, green mass), its straw, or something else. */
export const yieldOutputs = ["main", "straw", "other"] as const;

export type YieldOutput = (typeof yieldOutputs)[number];
