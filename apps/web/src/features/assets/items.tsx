import { useMemo } from "react";
import { label as enumLabel, useT } from "../../core/i18n";
import { useAssets } from "./queries";
import { assetIcon } from "./badges";
import type { PickItem } from "../../core/Pickers";

export function useAssetItems(): PickItem[] {
  const assets = useAssets();
  const t = useT();
  return useMemo(
    () =>
      [...(assets.data ?? [])]
        .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "machine" ? -1 : 1))
        .map((a) => {
          const Icon = assetIcon(a);
          return {
            id: a.id,
            label: a.name,
            sub: enumLabel(t, "assetType", a.type),
            group: t(a.kind === "machine" ? "nav.machines" : "nav.buildings"),
            icon: (
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-ink">
                <Icon size={15} aria-hidden />
              </span>
            ),
          };
        }),
    [assets.data, t],
  );
}
