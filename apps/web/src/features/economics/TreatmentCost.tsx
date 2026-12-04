import { AlertTriangle } from "lucide-react";
import { Badge } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useMoney } from "./labels";
import { useTreatmentCosts } from "./queries";

/**
 * What a treatment's products cost (all fields of a group added up), for owners and admins in the treatment lists;
 * nothing for anyone else. A planned treatment costs nothing yet, so it shows nothing.
 */
export function TreatmentCost({ treatmentIds }: { treatmentIds: string[] }) {
  const { can } = useOrg();
  return can("economics.manage") ? <Cost treatmentIds={treatmentIds} /> : null;
}

function Cost({ treatmentIds }: { treatmentIds: string[] }) {
  const t = useT();
  const money = useMoney();
  const costs = useTreatmentCosts();
  const found = (costs.data ?? []).filter((c) => treatmentIds.includes(c.treatmentId) && c.lines.length);
  if (!found.length) return null;
  const cost = { total: found.reduce((s, c) => s + c.total, 0), areaHa: found.reduce((s, c) => s + c.areaHa, 0), unpriced: found.reduce((s, c) => s + c.unpriced, 0) };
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
