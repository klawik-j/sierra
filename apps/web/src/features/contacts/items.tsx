import { useMemo } from "react";
import { contactCategories } from "@sierra/shared";
import { useT } from "../../core/i18n";
import { useContacts } from "./queries";
import { Avatar } from "../../core/ui";
import type { PickItem } from "../../core/Pickers";

export function useContactItems(): PickItem[] {
  const contacts = useContacts();
  const t = useT();
  return useMemo(
    () =>
      [...(contacts.data ?? [])]
        .sort((a, b) => contactCategories.indexOf(a.category) - contactCategories.indexOf(b.category) || a.name.localeCompare(b.name))
        .map((c) => ({ id: c.id, label: c.name, sub: c.company ?? c.phone ?? undefined, group: t(`contactCat.${c.category}`), icon: <Avatar name={c.name} size={28} className="ring-0" /> })),
    [contacts.data, t],
  );
}
