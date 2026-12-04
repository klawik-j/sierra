import { LogOut } from "lucide-react";
import { Button, PageHeader } from "../../core/ui";
import { useT } from "../../core/i18n";
import { useOrg } from "../../core/org";
import { logout } from "../auth";
import { Categories } from "./CategoriesPanel";
import { Profile, Appearance, Password } from "./ProfilePanels";
import { Farm, Farms } from "./FarmPanels";
import { Panel } from "./Panel";
import { KsefConnection } from "../ksef";

export function SettingsPage() {
  const t = useT();
  const { can } = useOrg();
  return (
    <>
      <PageHeader title={t("nav.settings")} />
      <div className="grid max-w-4xl grid-cols-1 gap-8">
        <Profile />
        <Appearance />
        <Password />
        {can("org.manage") && <Farm />}
        {can("org.manage") && (
          <div id="ksef" className="scroll-mt-20">
            <Panel title={t("ksef.settingsTitle")} text={t("ksef.settingsText")}>
              <KsefConnection />
            </Panel>
          </div>
        )}
        {can("categories.manage") && <Categories />}
        <Farms />
        <div className="flex justify-start border-t border-line pt-6">
          <Button variant="danger" icon={<LogOut size={18} aria-hidden />} onClick={logout}>
            {t("auth.logout")}
          </Button>
        </div>
      </div>
    </>
  );
}
