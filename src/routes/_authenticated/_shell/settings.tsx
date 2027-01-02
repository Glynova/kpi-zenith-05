import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { ComplianceSettings } from "@/components/compliance-settings";
import { InventorySettings } from "@/components/inventory-settings";
import { ReceiptSettings } from "@/components/receipt-settings";
import { BackHeader, FilterPills, PageStage } from "@/components/shop-ui";
import { StoreTaxSetupHub } from "@/components/store-tax-setup-hub";
import { TaxSettingsPanel } from "@/components/tax/tax-settings-panel";
import { TeamAccess } from "@/components/team-access";
import { useBusiness } from "@/lib/business-context";

export const Route = createFileRoute("/_authenticated/_shell/settings")({
  validateSearch: (search: Record<string, unknown>): { tab?: string } => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
  }),
  component: SettingsPage,
});

type SettingsTab = "store" | "tax" | "receipt" | "inventory" | "compliance" | "team";

function SettingsPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const { businessId, role } = useBusiness();
  const initialTab: SettingsTab =
    search.tab === "tax" ||
    search.tab === "receipt" ||
    search.tab === "inventory" ||
    search.tab === "compliance" ||
    search.tab === "team"
      ? search.tab
      : "store";
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const canManageTeam = role === "owner" || role === "admin" || role === "manager";

  return (
    <PageStage size="wide">
      <BackHeader title="Settings" backTo="/more" />

      <FilterPills
        value={tab}
        onChange={setTab}
        options={[
          { id: "store", label: "Shop & Tax Setup" },
          { id: "tax", label: "Tax Engine" },
          { id: "receipt", label: "Receipt & Printer" },
          { id: "inventory", label: "Inventory" },
          { id: "compliance", label: "Compliance" },
          { id: "team", label: "Team & Access" },
        ]}
      />

      {tab === "store" && <StoreTaxSetupHub onBack={() => void navigate({ to: "/more" })} />}
      {tab === "tax" && <TaxSettingsPanel />}
      {tab === "receipt" && <ReceiptSettings />}
      {tab === "inventory" && <InventorySettings />}
      {tab === "compliance" && <ComplianceSettings />}
      {tab === "team" && businessId && (
        <TeamAccess businessId={businessId} canManage={canManageTeam} />
      )}
    </PageStage>
  );
}
