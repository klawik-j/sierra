import { keepPreviousData } from "@tanstack/react-query";
import { useOrgQuery } from "../../core/queries";

/** Every product of the farm, archived ones included: old treatments still name them. */
export const useProducts = () => useOrgQuery("/products", []);

/** Which official register Sierra holds (its date); it changes once a month at most. */
export const useRegisterInfo = () => useOrgQuery("/register", [], { staleTime: 10 * 60_000 });

/** Register products matching the typed text; asked from two characters on, the last answer kept while typing. */
export const useRegisterSearch = (q: string) => {
  const text = q.trim();
  return useOrgQuery("/register/products", [{ q: text }], { enabled: text.length >= 2, staleTime: 10 * 60_000, placeholderData: keepPreviousData });
};

/** A register product with every use on its label. */
export const useRegisterEntry = (id: string | null | undefined) => useOrgQuery("/register/products/:id", [{ id: id ?? "" }], { enabled: !!id, staleTime: 10 * 60_000 });
