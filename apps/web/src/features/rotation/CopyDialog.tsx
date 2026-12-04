import { useState } from "react";
import { Button, Field, Modal, Select } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";
import { useToast } from "../../core/toast";
import { FieldChecklist, PickChip, toggle } from "./FieldChecklist";
import type { RotationRow } from "./grid";

/**
 * A season's crops copied to another one, usually the next: crop, variety, role, area and planned yield. Fields that
 * already have a crop in the target season are shown but cannot be ticked; the copy never overwrites.
 */
export function CopyDialog({ rows, seasons, initialFrom, onClose, onDone }: { rows: readonly RotationRow[]; seasons: readonly number[]; initialFrom: number; onClose: () => void; onDone?: (to: number) => void }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const toast = useToast();
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialFrom + 1);
  const has = (r: RotationRow, s: number) => (r.cells.get(s) ?? []).length > 0;
  const candidates = (f: number, tt: number) => rows.filter((r) => has(r, f) && !has(r, tt)).map((r) => r.fieldId);
  const [picked, setPicked] = useState<string[]>(() => candidates(initialFrom, initialFrom + 1));
  const [busy, setBusy] = useState(false);
  const shown = rows.filter((r) => has(r, from));
  const open = candidates(from, to);
  const choices = [...new Set([...seasons, from + 1, to])].sort((a, b) => a - b);

  const change = (f: number, tt: number) => {
    setFrom(f);
    setTo(tt);
    setPicked(candidates(f, tt));
  };

  const submit = async () => {
    if (!picked.length) return;
    setBusy(true);
    const result = await act(() => orgApi.post("/rotation/copy", { from, to, fieldIds: picked }));
    setBusy(false);
    if (result) {
      toast.push(t("rotation.copied", { n: result.fields, year: to }));
      onDone?.(to);
      onClose();
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      onSubmit={submit}
      title={t("rotation.copyTitle")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" busy={busy} disabled={!picked.length}>
            {t("rotation.copySave", { n: picked.length })}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("rotation.copyFrom")}>
            <Select value={from} onChange={(e) => change(Number(e.target.value), Number(e.target.value) + 1)}>
              {choices.map((s) => (
                <option key={s} value={s}>
                  {t("fieldwork.season", { year: s })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("rotation.copyTo")}>
            <Select value={to} onChange={(e) => change(from, Number(e.target.value))}>
              {choices
                .filter((s) => s !== from)
                .map((s) => (
                  <option key={s} value={s}>
                    {t("fieldwork.season", { year: s })}
                  </option>
                ))}
            </Select>
          </Field>
        </div>
        <p className="text-sm text-muted">{t("rotation.copyHint")}</p>
        {shown.length ? (
          <div className="grid gap-2.5">
            <div className="flex flex-wrap gap-2">
              <PickChip active={open.length > 0 && open.every((id) => picked.includes(id))} onClick={() => setPicked(open)}>
                {t("rotation.pickAll")} <span className="font-semibold text-muted">· {open.length}</span>
              </PickChip>
            </div>
            <FieldChecklist rows={shown} picked={picked} onToggle={(id) => setPicked((p) => toggle(p, id))} season={to} before={from} disabled={(r) => has(r, to)} />
          </div>
        ) : (
          <p className="text-muted">{t("rotation.copyNothing", { year: from })}</p>
        )}
      </div>
    </Modal>
  );
}
