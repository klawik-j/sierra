import { AlertTriangle } from "lucide-react";
import { Badge } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useMoney } from "./labels";
import { useTreatmentCosts } from "./queries";

/** What a treatment's products cost, for owners and admins in the treatment lists; nothing for anyone else. */
export function TreatmentCost({ treatmentId }: { treatmentId: string }) {
  const { can } = useOrg();
  return can("economics.manage") ? <Cost treatmentId={treatmentId} /> : null;
}

function Cost({ treatmentId }: { treatmentId: string }) {
  const t = useT();
  const money = useMoney();
  const costs = useTreatmentCosts();
  const cost = costs.data?.find((c) => c.treatmentId === treatmentId);
  if (!cost || !cost.lines.length) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-sm">
      <span className="font-semibold">{t("economics.treatmentCost", { value: money.zl(cost.total) })}</span>
      <span className="text-muted">{t("economics.perHaValue", { value: money.perHa(cost.total, cost.areaHa) ?? "—" })}</span>
      {cost.unpriced > 0 && (
        <Badge tone="warn" icon={<AlertTriangle size={12} aria-hidden />}>
          {t("economics.unpricedCount", { n: cost.unpriced })}
        </Badge>
      )}
    </span>
  );
}
