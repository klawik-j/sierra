import { Thermometer, TreePalm, type LucideIcon } from "lucide-react";
import type { AbsenceKind } from "@sierra/shared";
import { useT } from "../../core/i18n";
import { Badge } from "../../core/ui";

export const absenceMeta: Record<AbsenceKind, { icon: LucideIcon; tone: "info" | "warn"; cell: string }> = {
  vacation: { icon: TreePalm, tone: "info", cell: "bg-info-soft text-info" },
  sick: { icon: Thermometer, tone: "warn", cell: "bg-warn-soft text-warn" },
};

export function AbsenceBadge({ kind }: { kind: AbsenceKind }) {
  const t = useT();
  const meta = absenceMeta[kind];
  return (
    <Badge tone={meta.tone} icon={<meta.icon size={13} aria-hidden />}>
      {t(`absence.${kind}`)}
    </Badge>
  );
}
