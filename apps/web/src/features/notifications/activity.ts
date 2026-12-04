import type { ActivityDto } from "@sierra/shared";
import { label, type TFn } from "../../core/i18n";

/** Human sentence for a history entry, without the actor ("changed status: To do → Done"). */
export function activityText(t: TFn, a: ActivityDto, memberName: (id: string) => string, day: (d: string) => string, minutes: (m: number) => string): string {
  const d = a.data as Record<string, any>;
  // Recorded on both the field and the ticket it came from.
  if (a.action === "treatmentAdded" || a.action === "treatmentPlanned" || a.action === "treatmentDone") return t(`activity.${a.action}`, { kind: label(t, "treatmentKind", String(d.kind)), date: day(String(d.date)) });
  if (a.entityType === "asset") {
    if (a.action === "created") return t("activity.assetCreated");
    if (a.action === "status") return t("activity.assetStatus", { to: label(t, "assetStatus", String(d.to)) });
    if (a.action === "parcelAdded") return t("activity.parcelAdded", { number: String(d.number ?? "") });
    if (a.action === "parcelRemoved") return t("activity.parcelRemoved", { number: String(d.number ?? "") });
    if (a.action === "boundaryDrawn" || a.action === "boundaryReset") return t(`activity.${a.action}`);
    if (a.action === "fieldSplit" || a.action === "fieldMerged") return t(`activity.${a.action}`, { names: ((d.names as string[] | undefined) ?? []).join(", ") });
    if (a.action === "splitFrom" || a.action === "mergedInto") return t(`activity.${a.action}`, { name: String(d.name ?? "") });
    if (a.action === "lpisImported") return t("activity.lpisImported", { list: ((d.designations as string[] | undefined) ?? []).join(", "), year: String(d.season ?? "") });
    if (a.action === "exclusionAdded" || a.action === "exclusionRemoved") return t(`activity.${a.action}`, { name: String(d.name ?? "") });
    if (a.action === "treatmentRemoved") return t("activity.treatmentRemoved", { kind: label(t, "treatmentKind", String(d.kind)), date: day(String(d.date)) });
    if (a.action === "yieldAdded") return t("activity.yieldAdded", { quantity: `${d.quantity} ${label(t, "yieldUnit", String(d.unit))}` });
    return t("activity.assetEdited");
  }
  switch (a.action) {
    case "created":
      return d.fromNote ? t("activity.createdFromNote") : t("activity.created");
    case "status":
      return t("activity.status", { from: label(t, "status", String(d.from)), to: label(t, "status", String(d.to)) });
    case "assigned": {
      const parts: string[] = [];
      if (d.added?.length) parts.push(t("activity.assignedAdded", { names: (d.added as string[]).map(memberName).join(", ") }));
      if (d.removed?.length) parts.push(t("activity.assignedRemoved", { names: (d.removed as string[]).map(memberName).join(", ") }));
      return parts.join(t("activity.join"));
    }
    case "priority":
      return t("activity.priority", { to: label(t, "priority", String(d.to)) });
    case "due":
      return d.to ? t("activity.due", { to: day(String(d.to)) }) : t("activity.dueCleared");
    case "edited":
      return t("activity.edited");
    case "commented":
      return t("activity.commented");
    case "photo":
      return d.tag === "before" ? t("activity.photoBefore") : d.tag === "after" ? t("activity.photoAfter") : t("activity.photo");
    case "file":
      return t("activity.file");
    case "time":
      return t("activity.time", { time: minutes(Number(d.minutes) || 0) });
    case "deleted":
      return t("activity.deleted");
    default:
      return a.action;
  }
}
