import { useMemo } from "react";
import { label as enumLabel, useT } from "../../core/i18n";
import { useAssets } from "./queries";
import { assetIcon } from "./badges";
import { assetKindMeta } from "./kinds";
import { assetKinds } from "@sierra/shared";
import type { PickItem } from "../../core/Pickers";

export function useAssetItems(): PickItem[] {
  const assets = useAssets();
  const t = useT();
  return useMemo(
    () =>
      [...(assets.data ?? [])]
        .sort((a, b) => assetKinds.indexOf(a.kind) - assetKinds.indexOf(b.kind) || a.name.localeCompare(b.name))
        .map((a) => {
          const Icon = assetIcon(a);
          return {
            id: a.id,
            label: a.name,
            sub: enumLabel(t, "assetType", a.type),
            group: t(assetKindMeta[a.kind].nav),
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
