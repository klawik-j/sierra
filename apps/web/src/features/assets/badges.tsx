import type { LucideIcon } from "lucide-react";
import type { AssetDto, AssetStatus } from "@sierra/shared";
import { dueState } from "../../core/format";
import { useT } from "../../core/i18n";
import { buildingIcons, machineIcons } from "./assetIcons";
import { Badge } from "../../core/ui";

export const assetIcon = (asset: Pick<AssetDto, "kind" | "type">): LucideIcon =>
  asset.kind === "machine" ? (machineIcons[asset.type as keyof typeof machineIcons] ?? machineIcons.other) : (buildingIcons[asset.type as keyof typeof buildingIcons] ?? buildingIcons.other);

const assetStatusTone: Record<AssetStatus, "primary" | "warn" | "danger" | "muted"> = {
  operational: "primary",
  attention: "warn",
  out_of_service: "danger",
  retired: "muted",
};

export function AssetStatusBadge({ status }: { status: AssetStatus }) {
  const t = useT();
  return <Badge tone={assetStatusTone[status]}>{t(`assetStatus.${status}`)}</Badge>;
}

/** Machine deadlines (inspection, insurance, service) that are overdue or due within `days`. */
export function assetDeadlines(asset: AssetDto, days = 30) {
  const d = asset.details;
  return (
    [
      ["inspection", d.inspectionDue],
      ["insurance", d.insuranceDue],
      ["service", d.serviceDue],
    ] as const
  )
    .filter((x): x is [(typeof x)[0], string] => !!x[1])
    .map(([kind, day]) => ({ kind, day, ...dueState(day, 14) }))
    .filter((x) => x.days <= days)
    .sort((a, b) => a.days - b.days);
}
