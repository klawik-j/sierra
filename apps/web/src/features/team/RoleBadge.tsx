import { Crown, HardHat, Shield, type LucideIcon } from "lucide-react";
import type { Role } from "@sierra/shared";
import { useT } from "../../core/i18n";
import { Badge } from "../../core/ui";

const roleMeta: Record<Role, { icon: LucideIcon; tone: "primary" | "info" | "neutral" }> = {
  owner: { icon: Crown, tone: "primary" },
  admin: { icon: Shield, tone: "info" },
  employee: { icon: HardHat, tone: "neutral" },
};

export function RoleBadge({ role }: { role: Role }) {
  const t = useT();
  const meta = roleMeta[role];
  return (
    <Badge tone={meta.tone} icon={<meta.icon size={12} aria-hidden />}>
      {t(`role.${role}`)}
    </Badge>
  );
}
