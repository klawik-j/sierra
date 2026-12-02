import { Plus, RefreshCw, Trash2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import type { AssetDto, FieldDetailDto, ParcelDto } from "@sierra/shared";
import { FieldsIcon } from "../assets";
import { LandMap, type MapShape } from "./LandMap";
import { Badge, Button, Card, EmptyState, IconButton, Section, Skeleton, tapHeight, useConfirm } from "../../core/ui";
import { useFmt } from "../../core/format";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { useAssets } from "../assets";
import { SatelliteNoOutline, SatellitePanel, useSatellite } from "../satellite";
import { useToast } from "../../core/toast";
import { AddParcelDialog, ParcelFacts } from "./AddParcelDialog";

function Stat({ title, value, note, warn }: { title: string; value: ReactNode; note?: string; warn?: boolean }) {
  return (
    <div className="min-w-0 p-4">
      <p className="text-xs font-bold uppercase tracking-wide text-muted">{title}</p>
      <p className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight">{value}</p>
      {note && <p className={warn ? "text-sm font-semibold text-warn" : "text-sm text-muted"}>{note}</p>}
    </div>
  );
}

/** The land of a field: its outline on the map, areas, soil classes and the cadastral parcels it lies on. */
export function FieldLand({ asset, land }: { asset: AssetDto; land: FieldDetailDto | undefined }) {
  const t = useT();
  const fmt = useFmt();
  const { can } = useOrg();
  const [adding, setAdding] = useState(false);
  const manage = can("assets.manage");
  const satellite = useSatellite(asset.id, land);

  const shapes = useMemo(() => {
    if (!land) return [];
    const out: MapShape[] = land.parcels.map((p) => ({ id: p.id, geometry: p.geometry, tone: "parcel", label: land.parcels.length > 1 ? p.number : undefined }));
    if (land.boundary) out.push({ id: asset.id, geometry: land.boundary, tone: "field" });
    return out;
  }, [land, asset.id]);

  const addButton = manage && land && (
    <Button size="sm" className={tapHeight} icon={<Plus size={16} aria-hidden />} onClick={() => setAdding(true)}>
      {t("fields.add.title")}
    </Button>
  );

  return (
    <Section title={t("fields.land")} count={land?.parcelCount || undefined} actions={land?.parcelCount ? addButton : undefined}>
      {!land ? (
        <Skeleton className="h-64 rounded-card" />
      ) : !land.parcelCount ? (
        <div className="grid gap-3">
          <EmptyState icon={<FieldsIcon size={24} aria-hidden />} title={t("fields.noParcels")} text={manage ? t("fields.noParcelsText") : t("fields.noParcelsView")} action={manage ? <Button variant="primary" icon={<Plus size={18} aria-hidden />} onClick={() => setAdding(true)}>{t("fields.add.title")}</Button> : undefined} />
          <SatelliteNoOutline />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          <LandMap shapes={shapes} fitKey={land.parcels.map((p) => p.id).join()} dataLayers={satellite.dataLayers} raster={satellite.raster} onPick={satellite.onPick} className="h-80 sm:h-96" />
          <SatellitePanel sat={satellite} fieldId={asset.id} />

          <Card className="grid grid-cols-1 divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            <Stat title={t("fields.area.forCalc")} value={land.areaHa !== null ? fmt.ha(land.areaHa) : "—"} note={land.areaBasis ? t(`fields.area.basis.${land.areaBasis}`) : undefined} />
            <Stat
              title={t("fields.area.registered")}
              value={land.parcelsAreaHa !== null ? fmt.ha(land.parcelsAreaHa) : "—"}
              note={land.parcelsAreaOfficial ? t("fields.area.official") : t("fields.area.partlyComputed")}
              warn={!land.parcelsAreaOfficial}
            />
          </Card>

          <Card className="p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">{t("fields.soilClasses")}</p>
            {land.soilClasses.length ? (
              <>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {land.soilClasses.map((c) => (
                    <Badge key={c} tone="primary">
                      {c}
                    </Badge>
                  ))}
                </div>
                <p className="mt-2 text-sm text-muted">{t("fields.soilHint")}</p>
              </>
            ) : (
              <p className="mt-1 text-sm text-muted">{t("fields.soilNone")}</p>
            )}
          </Card>

          <div>
            <h3 className="mb-2 text-sm font-bold">
              {t("fields.parcels")} <span className="font-semibold text-muted">· {t("fields.parcelsCount", { n: land.parcelCount })}</span>
            </h3>
            <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-raise">
              {land.parcels.map((p) => (
                <ParcelRow key={p.id} fieldId={asset.id} parcel={p} manage={manage} />
              ))}
            </ul>
            <p className="mt-2 text-xs text-muted">{t("fields.source")}</p>
          </div>
        </div>
      )}
      {adding && land && <AddParcelDialog fieldId={asset.id} land={land} onClose={() => setAdding(false)} />}
    </Section>
  );
}

function ParcelRow({ fieldId, parcel, manage }: { fieldId: string; parcel: ParcelDto; manage: boolean }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const toast = useToast();
  const assets = useAssets();
  const [refreshing, setRefreshing] = useState(false);
  const others = parcel.otherFieldIds.map((id) => assets.data?.find((a) => a.id === id)?.name).filter(Boolean);

  const refresh = async () => {
    setRefreshing(true);
    const result = await act(() => orgApi.post("/fields/:id/parcels/:parcelId/refresh", { id: fieldId, parcelId: parcel.id }, {}));
    setRefreshing(false);
    if (result) toast.push(result.registry === "ok" ? t("fields.parcel.refreshed") : t("fields.parcel.stillComputed"));
  };
  const remove = async () => {
    if (!(await confirm({ title: t("fields.parcel.removeTitle"), message: t("fields.parcel.removeText", { number: parcel.number }), confirmLabel: t("common.remove"), danger: true }))) return;
    await act(() => orgApi.del("/fields/:id/parcels/:parcelId", { id: fieldId, parcelId: parcel.id }));
  };

  return (
    <li className="flex items-start gap-1 py-3 pl-4 pr-1.5">
      <div className="min-w-0 flex-1">
        <ParcelFacts parcel={parcel} />
        {parcel.areaSource === "computed" && <p className="mt-1.5 text-sm text-muted">{t("fields.area.computedHint")}</p>}
        {others.length > 0 && <p className="mt-1.5 text-sm text-muted">{t("fields.parcel.also", { names: others.join(", ") })}</p>}
      </div>
      {manage && (
        <div className="flex shrink-0 flex-col">
          <IconButton label={t("fields.parcel.refresh")} onClick={refresh} disabled={refreshing}>
            <RefreshCw size={16} className={refreshing ? "animate-spin" : undefined} aria-hidden />
          </IconButton>
          <IconButton label={t("fields.parcel.remove")} onClick={remove}>
            <Trash2 size={16} aria-hidden />
          </IconButton>
        </div>
      )}
    </li>
  );
}
