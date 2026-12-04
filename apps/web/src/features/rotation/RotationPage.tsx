import { Copy, Download, Layers, Map as MapIcon, Rows3, Sprout, Target } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { rotationHints, type CropDto } from "@sierra/shared";
import { Button, buttonClass, Chip, EmptyState, PageHeader, PageLoader, Segmented, Select, tapHeightOptions } from "../../core/ui";
import { useForms } from "../../core/forms";
import { label, useLocale, useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { FieldsIcon, useAssets } from "../assets";
import { useFields } from "../fields";
import { currentSeason, useCrops, useYields } from "../fieldwork";
import { csv, fileSlug, mime, saveFile, xlsx } from "../records";
import { CellSheet } from "./CellSheet";
import { CopyDialog } from "./CopyDialog";
import { cropsTable, rotationTable } from "./exportRotation";
import { FillDialog } from "./FillDialog";
import { buildRows, filterRows, groupRows, NO_CROP, rowArea, seasonAreas, seasonWindow, type RotationRow } from "./grid";
import { hintsByCell } from "./hints";
import { PlanView } from "./PlanView";
import { RotationList } from "./RotationList";
import { RotationMap } from "./RotationMap";
import { RotationTable, type GridActions } from "./RotationTable";
import { useRotationSeason } from "./season";
import { SeasonCard } from "./SeasonCard";
import { SeasonSwitcher } from "./SeasonParts";

const views = ["grid", "map", "plan"] as const;
type View = (typeof views)[number];

/**
 * `/rotation` (Płodozmian): fields × seasons, three back, the current one and two ahead. Crops as colour chips set with
 * a tap, a crop filled down a season for many fields, a season copied forward, the map coloured by a season, planned
 * against recorded yield, rotation hints, and the grid as XLSX or CSV.
 */
export function RotationPage() {
  const t = useT();
  const { locale } = useLocale();
  const { can, org } = useOrg();
  const forms = useForms();
  const manage = can("fieldwork.manage");
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const view: View = (views as readonly string[]).includes(params.get("view") ?? "") ? (params.get("view") as View) : "grid";
  const type = params.get("type") ?? "";
  const cropFilter = params.get("crop") ?? "";
  const grouped = params.get("group") === "1";

  const [season, setSeason] = useRotationSeason();
  const now = currentSeason();
  const [center, setCenter] = useState(() => (season < now - 3 || season > now + 2 ? season : now));
  const seasons = seasonWindow(center);
  const shift = (by: number) => {
    setCenter((c) => c + by);
    if (!seasonWindow(center + by).includes(season)) setSeason(season + by);
  };
  const [cell, setCell] = useState<{ fieldId: string; season: number } | null>(null);
  const [fill, setFill] = useState<{ season: number } | null>(null);
  const [copyFrom, setCopyFrom] = useState<number | null>(null);

  const assets = useAssets();
  const land = useFields();
  const crops = useCrops();
  const yields = useYields();
  const rows = useMemo(() => buildRows(assets.data ?? [], land.data ?? [], crops.data ?? [], locale), [assets.data, land.data, crops.data, locale]);
  const shown = useMemo(() => filterRows(rows, season, { type, crop: cropFilter }), [rows, season, type, cropFilter]);
  const groups = grouped ? groupRows(shown, season, t) : null;
  // The chosen season's areas: a past season keeps the area it had when a field's land changed later.
  const fieldInfo = useMemo(() => rows.map((r) => ({ fieldId: r.fieldId, type: r.type, areaHa: rowArea(r, season) })), [rows, season]);
  const hints = useMemo(() => rotationHints(fieldInfo, crops.data ?? []), [fieldInfo, crops.data]);
  const cellHints = useMemo(() => hintsByCell(hints), [hints]);
  const types = [...new Set(rows.map((r) => r.type))];
  const seasonCrops = seasonAreas(rows, season, t);
  const fieldName = (id: string) => rows.find((r) => r.fieldId === id)?.name ?? "";
  const loaded = assets.data && land.data && crops.data && yields.data;

  const editCrop = (crop: CropDto) => forms.open({ kind: "crop", crop });
  const addCrop = (row: RotationRow, s: number) => forms.open({ kind: "crop", preset: { fieldId: row.fieldId, season: s } });
  const actions: GridActions = {
    editCrop: manage ? editCrop : undefined,
    addCrop: manage ? addCrop : undefined,
    openCell: (row, s) => setCell({ fieldId: row.fieldId, season: s }),
    fill: manage ? (s) => setFill({ season: s }) : undefined,
  };
  const exportFile = (kind: "xlsx" | "csv") => {
    const name = fileSlug(t("rotation.fileName"), org.name, `${seasons[0]}-${seasons.at(-1)}`);
    const grid = rotationTable(t, locale, shown, seasons);
    if (kind === "csv") return saveFile(`${name}.csv`, csv(grid, locale === "en" ? "en" : "pl"), mime.csv);
    const list = cropsTable(t, shown, seasons, yields.data ?? []);
    saveFile(`${name}.xlsx`, xlsx([{ name: t("rotation.sheetGrid"), ...grid }, { name: t("rotation.sheetCrops"), ...list }]), mime.xlsx);
  };
  const openRow = cell && rows.find((r) => r.fieldId === cell.fieldId);

  return (
    <>
      <PageHeader
        title={t("nav.rotation")}
        subtitle={t("rotation.subtitle")}
        actions={
          loaded &&
          rows.length > 0 && (
            <>
              {manage && (
                <>
                  <Button icon={<Layers size={18} aria-hidden />} onClick={() => setFill({ season })}>
                    {t("rotation.fill")}
                  </Button>
                  <Button icon={<Copy size={18} aria-hidden />} onClick={() => setCopyFrom(season)}>
                    {t("rotation.copy")}
                  </Button>
                </>
              )}
              <Button icon={<Download size={18} aria-hidden />} onClick={() => exportFile("xlsx")}>
                {t("rotation.exportXlsx")}
              </Button>
              <Button variant="ghost" onClick={() => exportFile("csv")}>
                {t("rotation.exportCsv")}
              </Button>
            </>
          )
        }
      />
      {!loaded ? (
        <PageLoader />
      ) : !rows.length ? (
        <EmptyState
          icon={<FieldsIcon size={22} aria-hidden />}
          title={t("crops.noFields")}
          text={t("rotation.noFieldsText")}
          action={
            <Link to="/fields" className={buttonClass({ variant: "primary" })}>
              {t("nav.fields")}
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <SeasonSwitcher seasons={seasons} value={season} onChange={setSeason} onShift={shift} className="max-w-full" />
            <Segmented
              className={`ml-auto max-sm:ml-0 max-sm:w-full ${tapHeightOptions}`}
              label={t("rotation.view")}
              value={view}
              onChange={(v) => set("view", v === "grid" ? null : v)}
              options={[
                { value: "grid", label: <ViewLabel icon={<Rows3 size={16} aria-hidden />} text={t("rotation.view.grid")} /> },
                { value: "map", label: <ViewLabel icon={<MapIcon size={16} aria-hidden />} text={t("rotation.view.map")} /> },
                { value: "plan", label: <ViewLabel icon={<Target size={16} aria-hidden />} text={t("rotation.view.plan")} /> },
              ]}
            />
          </div>
          <SeasonCard season={season} areas={seasonCrops} fields={fieldInfo} crops={crops.data!} hints={hints} fieldName={fieldName} />
          {view === "grid" && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {types.length > 1 && (
                  <Select value={type} onChange={(e) => set("type", e.target.value || null)} aria-label={t("rotation.filterType")} className="w-auto min-w-36">
                    <option value="">{t("rotation.allTypes")}</option>
                    {types.map((ty) => (
                      <option key={ty} value={ty}>
                        {label(t, "assetType", ty)}
                      </option>
                    ))}
                  </Select>
                )}
                <Select value={cropFilter} onChange={(e) => set("crop", e.target.value || null)} aria-label={t("rotation.filterCrop", { year: season })} className="w-auto min-w-44">
                  <option value="">{t("rotation.allCrops", { year: season })}</option>
                  {seasonCrops.map((a) => (
                    <option key={a.key} value={a.key}>
                      {a.label}
                    </option>
                  ))}
                  {cropFilter && cropFilter !== NO_CROP && !seasonCrops.some((a) => a.key === cropFilter) && <option value={cropFilter}>{cropFilter}</option>}
                </Select>
                <Chip active={grouped} onClick={() => set("group", grouped ? null : "1")} className="max-lg:min-h-tap">
                  {t("rotation.group", { year: season })}
                </Chip>
              </div>
              {shown.length ? (
                <>
                  <div className="max-lg:hidden">
                    <RotationTable rows={shown} groups={groups} seasons={seasons} season={season} onSeason={setSeason} hints={cellHints} actions={actions} />
                  </div>
                  <div className="lg:hidden">
                    <RotationList rows={shown} groups={groups} seasons={seasons} season={season} hints={cellHints} actions={actions} />
                  </div>
                </>
              ) : (
                <EmptyState title={t("common.nothingFound")} />
              )}
            </>
          )}
          {view === "map" && <RotationMap rows={shown} seasons={seasons} season={season} />}
          {view === "plan" && <PlanView rows={shown} season={season} yields={yields.data!} manage={manage} onEdit={editCrop} />}
          <p className="text-sm text-muted">
            <Sprout size={15} className="mr-1 inline align-[-2px]" aria-hidden />
            {t("rotation.cropsLink")}{" "}
            <Link to={`/crops?season=${season}`} className="font-semibold text-primary-ink hover:underline">
              {t("crops.title")}
            </Link>
          </p>
        </div>
      )}
      {openRow && cell && (
        <CellSheet
          row={openRow}
          season={cell.season}
          hints={cellHints.get(`${cell.fieldId}:${cell.season}`) ?? []}
          onClose={() => setCell(null)}
          onEdit={
            manage
              ? (c) => {
                  setCell(null);
                  editCrop(c);
                }
              : undefined
          }
          onAdd={
            manage
              ? () => {
                  setCell(null);
                  addCrop(openRow, cell.season);
                }
              : undefined
          }
        />
      )}
      {fill && <FillDialog rows={shown} seasons={seasons} initialSeason={fill.season} onClose={() => setFill(null)} />}
      {copyFrom !== null && <CopyDialog rows={shown} seasons={seasons} initialFrom={copyFrom} onClose={() => setCopyFrom(null)} onDone={(to) => setSeason(to)} />}
    </>
  );
}

function ViewLabel({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {icon}
      {text}
    </span>
  );
}

