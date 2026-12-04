import { Download } from "lucide-react";
import { useMemo, useState } from "react";
import type { AssetDto, FieldDto } from "@sierra/shared";
import { Button, Field, Group, Modal, Segmented, Select, tapHeightOptions } from "../../core/ui";
import { useFmt } from "../../core/format";
import { label, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { cropName, currentSeason, seasonChoices, useCrops } from "../fieldwork";
import { fileSlug, saveFile, zip } from "../records";
import { geoJson, kml, shapefile, type FieldShape } from "./exportShapes";

type Format = "geojson" | "kml" | "shp";

/** Downloads the shapes of the farm's fields, or of the ones ticked, with the crop of a season. For everyone who sees fields. */
export function ExportFieldsDialog({ fields, land, onClose }: { fields: AssetDto[]; land: Map<string, FieldDto>; onClose: () => void }) {
  const t = useT();
  const fmt = useFmt();
  const { org } = useOrg();
  const [format, setFormat] = useState<Format>("shp");
  const [season, setSeason] = useState(currentSeason());
  const withShape = useMemo(() => fields.filter((f) => land.get(f.id)?.boundary), [fields, land]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(withShape.map((f) => f.id)));
  const crops = useCrops({ season });
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const download = () => {
    const shapes = withShape
      .filter((f) => picked.has(f.id))
      .map((f): FieldShape => {
        const l = land.get(f.id)!;
        const main = (crops.data ?? []).filter((c) => c.fieldId === f.id && c.role === "main");
        return {
          name: f.name,
          type: label(t, "assetType", f.type),
          areaHa: l.areaHa,
          treatableHa: l.treatableAreaHa,
          season,
          crop: main.length ? main.map((c) => cropName(t, c)).join("; ") : null,
          cropCode: main.length ? main.map((c) => c.crop).join("; ") : null,
          parcels: l.parcelTeryts,
          geometry: l.boundary!,
        };
      });
    const base = fileSlug(t("geo.export.fileName"), org.name, season);
    if (format === "geojson") saveFile(`${base}.geojson`, geoJson(shapes), "application/geo+json");
    else if (format === "kml") saveFile(`${base}.kml`, kml(shapes, `${org.name} – ${t("geo.export.fileName")} ${season}`), "application/vnd.google-earth.kml+xml");
    else saveFile(`${base}.zip`, zip(shapefile(shapes, base)), "application/zip");
    onClose();
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t("geo.export.title")}
      footer={
        <>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" icon={<Download size={18} aria-hidden />} disabled={!picked.size || crops.isPending} onClick={download}>
            {t("geo.export.download", { n: picked.size })}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Group label={t("geo.export.format")}>
          <Segmented
            label={t("geo.export.format")}
            value={format}
            onChange={setFormat}
            options={[
              { value: "shp", label: "Shapefile" },
              { value: "kml", label: "KML" },
              { value: "geojson", label: "GeoJSON" },
            ]}
            className={tapHeightOptions}
          />
          <p className="mt-1.5 text-sm text-muted">{t(`geo.export.formatHint.${format}`)}</p>
        </Group>
        <Field label={t("geo.export.season")} hint={t("geo.export.seasonHint")}>
          <Select value={season} onChange={(e) => setSeason(Number(e.target.value))}>
            {seasonChoices().map((s) => (
              <option key={s} value={s}>
                {t("fieldwork.season", { year: s })}
              </option>
            ))}
          </Select>
        </Field>
        <fieldset className="grid gap-1">
          <legend className="mb-1 flex w-full items-center gap-2 text-sm font-semibold">
            <span className="flex-1">{t("geo.export.fields", { n: picked.size, total: withShape.length })}</span>
            <Button size="sm" variant="ghost" className="max-lg:min-h-tap" onClick={() => setPicked(picked.size === withShape.length ? new Set() : new Set(withShape.map((f) => f.id)))}>
              {picked.size === withShape.length ? t("geo.export.none") : t("geo.export.all")}
            </Button>
          </legend>
          {fields.map((f) => {
            const l = land.get(f.id);
            const has = !!l?.boundary;
            return (
              <label key={f.id} className={has ? "flex min-h-tap cursor-pointer items-center gap-3 rounded-control px-2 hover:bg-surface-2" : "flex min-h-tap items-center gap-3 px-2 text-muted"}>
                <input type="checkbox" className="size-5 accent-primary" disabled={!has} checked={has && picked.has(f.id)} onChange={() => toggle(f.id)} />
                <span className="min-w-0 flex-1 truncate font-semibold">{f.name}</span>
                <span className="shrink-0 text-sm text-muted">{has ? (l.areaHa ? fmt.ha(l.areaHa) : "") : t("geo.export.noShape")}</span>
              </label>
            );
          })}
        </fieldset>
        <p className="text-xs text-muted">{t("geo.export.note")}</p>
      </div>
    </Modal>
  );
}
