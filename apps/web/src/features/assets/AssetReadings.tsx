import { ChevronDown, Gauge, Plus, X } from "lucide-react";
import { useState } from "react";
import { meterKinds, type AssetDetailDto, type MeterKind } from "@sierra/shared";
import { Button, Card, IconButton, Input, Section, Select } from "../../core/ui";
import { todayStr, useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";

export function Readings({ asset }: { asset: AssetDetailDto }) {
  const t = useT();
  const fmt = useFmt();
  const { member, user, can } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<MeterKind>(asset.km !== null && asset.hours === null ? "km" : "hours");
  const [value, setValue] = useState("");
  const [date, setDate] = useState(todayStr());
  const unit = (k: MeterKind) => (k === "hours" ? t("assets.unit.hours") : "km");
  const parsed = Number(value.replace(",", "."));
  const valid = value.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;

  const save = async () => {
    if (!valid) return;
    if (await act(() => orgApi.post("/assets/:id/readings", { id: asset.id }, { kind, value: parsed, recordedAt: date }))) {
      setValue("");
      setAdding(false);
    }
  };

  return (
    <Section
      title={t("assets.readings")}
      actions={
        !adding && (
          <Button size="sm" icon={<Plus size={16} aria-hidden />} onClick={() => setAdding(true)}>
            {t("assets.addReading")}
          </Button>
        )
      }
    >
      <Card className="overflow-hidden">
        <div className="grid grid-cols-2 divide-x divide-line">
          {meterKinds.map((k) => {
            const current = k === "hours" ? asset.hours : asset.km;
            return (
              <div key={k} className="p-4">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted">
                  <Gauge size={14} aria-hidden />
                  {t(`assets.meter.${k}`)}
                </p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight">
                  {current !== null ? fmt.number(current) : "—"} <span className="text-sm font-semibold text-muted">{current !== null && unit(k)}</span>
                </p>
              </div>
            );
          })}
        </div>
        {adding && (
          <form
            className="grid grid-cols-2 gap-2 border-t border-line p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Select value={kind} onChange={(e) => setKind(e.target.value as MeterKind)} aria-label={t("assets.meter")}>
              {meterKinds.map((k) => (
                <option key={k} value={k}>
                  {t(`assets.meter.${k}`)}
                </option>
              ))}
            </Select>
            <Input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder={unit(kind)} aria-label={t("assets.readingValue")} autoFocus />
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} max={todayStr()} aria-label={t("ticket.date")} />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setAdding(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="primary" disabled={!valid}>
                {t("common.save")}
              </Button>
            </div>
          </form>
        )}
        {asset.readings.length > 0 && (
          <details className="group border-t border-line">
            <summary className="flex min-h-10 list-none items-center gap-1.5 px-4 text-sm font-bold text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
              <ChevronDown size={16} className="transition-transform duration-150 group-open:rotate-180" aria-hidden />
              {t("assets.readingHistory", { n: asset.readings.length })}
            </summary>
            <ul className="divide-y divide-line border-t border-line">
              {asset.readings.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-1 pl-4 pr-1 text-sm">
                  <span className="w-24 shrink-0 font-bold tabular-nums">
                    {fmt.number(r.value)} {unit(r.kind)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-muted">
                    {fmt.day(r.recordedAt)} · {member(r.recordedBy)?.name ?? "—"}
                  </span>
                  {r.recordedBy === user.id || can("assets.manage") ? (
                    <IconButton label={t("common.delete")} className="size-9" onClick={() => act(() => orgApi.del("/assets/:id/readings/:readingId", { id: asset.id, readingId: r.id }))}>
                      <X size={15} aria-hidden />
                    </IconButton>
                  ) : (
                    <span className="size-9" />
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
    </Section>
  );
}
