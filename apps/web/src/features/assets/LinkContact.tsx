import { useState } from "react";
import { useContactItems } from "../contacts";
import { Button, EmptyState, Field, Input, Modal, Select } from "../../core/ui";
import { useForms } from "../../core/forms";
import { useT } from "../../core/i18n";
import { useAct, useOrgApi } from "../../core/queries";

export function LinkContact({ assetId, linked, onClose }: { assetId: string; linked: string[]; onClose: () => void }) {
  const t = useT();
  const forms = useForms();
  const orgApi = useOrgApi();
  const act = useAct();
  const items = useContactItems().filter((c) => !linked.includes(c.id));
  const [contactId, setContactId] = useState(items[0]?.id ?? "");
  const [role, setRole] = useState("");
  const save = async () => {
    if (!contactId) return;
    if (await act(() => orgApi.put("/assets/:id/contacts/:contactId", { id: assetId, contactId }, { role }))) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      onSubmit={save}
      title={t("assets.linkContact")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" variant="primary" disabled={!contactId}>
            {t("common.save")}
          </Button>
        </>
      }
    >
      {items.length ? (
        <div className="grid grid-cols-1 gap-4">
          <Field label={t("contacts.one")}>
            <Select value={contactId} onChange={(e) => setContactId(e.target.value)}>
              {items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                  {c.sub ? ` – ${c.sub}` : ""}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("assets.contactRole")} hint={t("assets.contactRoleHint")}>
            <Input value={role} onChange={(e) => setRole(e.target.value)} maxLength={80} />
          </Field>
        </div>
      ) : (
        <EmptyState
          title={t("contacts.empty")}
          action={
            <Button
              variant="primary"
              onClick={() => {
                onClose();
                forms.open({ kind: "contact" });
              }}
            >
              {t("contacts.new")}
            </Button>
          }
        />
      )}
    </Modal>
  );
}
