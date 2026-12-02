import type { LucideIcon } from "lucide-react";
import { useNavigate } from "react-router";
import { assetKinds, type AssetKind } from "@sierra/shared";
import { useT, type TKey } from "../../core/i18n";
import { Segmented, tapHeightOptions } from "../../core/ui";
import { buildingIcons, BuildingsIcon, fieldIcons, FieldsIcon, machineIcons, MachinesIcon } from "./assetIcons";

/** Where each kind of asset lives in the app: its list screen, its name in the navigation, its section icon and its type icons. */
export const assetKindMeta: Record<AssetKind, { path: string; nav: TKey; icon: LucideIcon; icons: Record<string, LucideIcon> }> = {
  machine: { path: "/machines", nav: "nav.machines", icon: MachinesIcon, icons: machineIcons },
  building: { path: "/buildings", nav: "nav.buildings", icon: BuildingsIcon, icons: buildingIcons },
  field: { path: "/fields", nav: "nav.fields", icon: FieldsIcon, icons: fieldIcons },
};

/** Phone-only switch between the asset lists; on desktop each has its own entry in the sidebar. */
export function AssetKindTabs({ kind }: { kind: AssetKind }) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <Segmented
      label={t("nav.assets")}
      value={kind}
      onChange={(k) => navigate(assetKindMeta[k].path)}
      options={assetKinds.map((k) => {
        const { icon: Icon, nav } = assetKindMeta[k];
        return { value: k, label: <><Icon size={17} aria-hidden />{t(nav)}</> };
      })}
      className={`flex lg:hidden ${tapHeightOptions}`}
    />
  );
}
