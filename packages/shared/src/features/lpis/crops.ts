import type { CropCode } from "../fieldwork";

/*
 * The crop a declared parcel grows, in Sierra's list. eWniosekPlus names crops in words ("pszenica zwyczajna ozima",
 * "pszenżyto ozime", "kukurydza na ziarno", "TUZ"), not by a code (docs/FEATURE-RESEARCH.md §17), so the words are
 * read: the plant, then its winter or spring form. What cannot be told for sure (maize without its use, wheat without
 * its form, mixtures) is left to the farmer: null.
 */

const plain = (s: string) =>
  ` ${s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;

export function cropFromArimr(name: string | null | undefined): CropCode | null {
  if (!name?.trim()) return null;
  const n = plain(name);
  const has = (...words: string[]) => words.some((w) => n.includes(w));
  const winter = has(" ozim");
  const spring = has(" jar");
  const form = (w: CropCode, s: CropCode) => (winter && !spring ? w : spring && !winter ? s : null);

  if (has("miedzyplon", "poplon", "wsiewk")) return "catch_crop";
  if (has(" ugor")) return "fallow";
  if (has("mieszank", "mieszan") && has(" zboz")) return "cereal_mix";
  if (has("mieszank", "mieszan")) return has("traw", " tuz ") ? "grass" : null;
  if (has("pszenzyt")) return form("winter_triticale", "spring_triticale");
  if (has("pszenic", "orkisz")) return form("winter_wheat", "spring_wheat");
  if (has("jeczmie", "jeczmi")) return form("winter_barley", "spring_barley");
  if (has(" zyto ", " zyta ")) return spring ? null : "winter_rye";
  if (has(" owies", " owsa ")) return "oats";
  if (has("rzepak")) return form("winter_rapeseed", "spring_rapeseed");
  if (has("kukurydz")) return has("ziarn", "corn cob", "ccm") ? "grain_maize" : has("kiszon", "zielon", "biogaz", "pasz") ? "silage_maize" : null;
  if (has("burak cukrow", "buraki cukrow")) return "sugar_beet";
  if (has("ziemniak")) return "potatoes";
  if (has(" groch", "peluszk")) return "peas";
  if (has("bobik")) return "faba_bean";
  if (has(" lubin")) return "lupin";
  if (has(" soja ", " soi ")) return "soybean";
  if (has("slonecznik")) return "sunflower";
  if (has(" gryka ", " gryki ")) return "buckwheat";
  if (has("koniczyn")) return "clover";
  if (has("lucern")) return "alfalfa";
  if (has(" tuz ", "trwale uzytki zielone", "uzytki zielone", " traw", " lak", "pastwisk")) return "grass";
  return null;
}

/** "A – pszenica zwyczajna ozima": what a field made of a declared parcel is called unless the farmer names it. */
export const lpisFieldName = (designation: string, cropName: string | null) => (cropName ? `${designation} – ${cropName}` : designation).slice(0, 120);
