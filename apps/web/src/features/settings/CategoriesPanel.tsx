import { Check, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { CategoryDto } from "@sierra/shared";
import { Button, IconButton, Input, useConfirm } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { useAct, useOrgApi } from "../../core/queries";
import { Panel } from "./Panel";

const PALETTE = ["#c2410c", "#b45309", "#4d7c0f", "#0f766e", "#1d4ed8", "#7e22ce", "#be185d", "#57534e"];

export function Categories() {
  const t = useT();
  const { categories } = useOrg();
  const orgApi = useOrgApi();
  const act = useAct();
  const [name, setName] = useState("");
  const [color, setColor] = useState(PALETTE[0]!);
  const add = async () => {
    if (!name.trim()) return;
    if (await act(() => orgApi.post("/categories", { name, color }))) {
      setName("");
      setColor(PALETTE[(categories.length + 1) % PALETTE.length]!);
    }
  };
  return (
    <Panel title={t("settings.categories")} text={t("settings.categoriesText")}>
      <ul className="grid grid-cols-1 gap-2">
        {categories.map((c) => (
          <CategoryRow key={c.id} category={c} />
        ))}
      </ul>
      <form
        className="mt-3 flex items-center gap-2 border-t border-line pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <ColorInput value={color} onChange={setColor} />
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("settings.newCategory")} maxLength={60} aria-label={t("settings.newCategory")} />
        <Button type="submit" icon={<Plus size={18} aria-hidden />} disabled={!name.trim()}>
          <span className="hidden sm:inline">{t("common.add")}</span>
        </Button>
      </form>
    </Panel>
  );
}

function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT();
  return (
    <label className="relative flex size-tap shrink-0 items-center justify-center rounded-control border border-line bg-surface" title={t("settings.color")}>
      <span className="size-5 rounded-full" style={{ background: value }} aria-hidden />
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" aria-label={t("settings.color")} />
    </label>
  );
}

function CategoryRow({ category }: { category: CategoryDto }) {
  const t = useT();
  const orgApi = useOrgApi();
  const act = useAct();
  const confirm = useConfirm();
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);
  const dirty = name.trim() !== category.name || color !== category.color;
  const save = () => act(() => orgApi.patch("/categories/:id", { id: category.id }, { name, color }));
  const remove = async () => {
    if (await confirm({ title: t("settings.deleteCategoryTitle"), message: t("settings.deleteCategoryText", { name: category.name }), confirmLabel: t("common.delete"), danger: true })) await act(() => orgApi.del("/categories/:id", { id: category.id }));
  };
  return (
    <li className="flex items-center gap-2">
      <ColorInput value={color} onChange={setColor} />
      <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label={t("ticket.category")} />
      {dirty ? (
        <IconButton label={t("common.save")} className="bg-primary text-on-primary hover:bg-primary-hover hover:text-on-primary" onClick={save} disabled={!name.trim()}>
          <Check size={19} strokeWidth={3} aria-hidden />
        </IconButton>
      ) : (
        <IconButton label={`${t("common.delete")}: ${category.name}`} onClick={remove}>
          <Trash2 size={18} aria-hidden />
        </IconButton>
      )}
    </li>
  );
}
