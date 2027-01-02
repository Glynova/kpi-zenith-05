import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import { BackHeader, FilterPills, PageStage } from "@/components/shop-ui";
import { EJournalAuditPanel } from "@/components/tax/ejournal-audit-panel";
import {
  BooksOfAccountsPanel,
  CasControlsAndDocsPanel,
  ReliefSlspPanel,
  ReturnsAndPeriodsPanel,
} from "@/components/tax/tax-hub-panels";
import { TaxSettingsPanel } from "@/components/tax/tax-settings-panel";
import { WithholdingCompliancePanel } from "@/components/tax/withholding-compliance-panel";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/tax")({
  component: TaxHubPage,
});

type TaxTab = "books" | "returns" | "withholding" | "relief" | "ejournal" | "cas" | "settings";

function TaxHubPage() {
  const { state } = useShopStore();
  const [tab, setTab] = useState<TaxTab>("books");

  const tabs: { id: TaxTab; label: string }[] = [
    { id: "books", label: "Books of Accounts" },
    { id: "returns", label: "Returns & Summary" },
    ...(state.country === "PH"
      ? [
          { id: "withholding" as const, label: "Withholding (EWT/CWT)" },
          { id: "relief" as const, label: "RELIEF .DAT" },
        ]
      : []),
    { id: "ejournal", label: "E-Journal" },
    { id: "cas", label: "Audit & Docs" },
    { id: "settings", label: "Tax Rules" },
  ];

  return (
    <PageStage size="wide">
      <BackHeader title="Receipts & Tax Hub" backTo="/money" />

      <FilterPills<TaxTab> singleRow value={tab} onChange={setTab} options={tabs} />

      {tab === "books" && <BooksOfAccountsPanel />}
      {tab === "returns" && <ReturnsAndPeriodsPanel />}
      {tab === "withholding" && <WithholdingCompliancePanel />}
      {tab === "relief" && <ReliefSlspPanel />}
      {tab === "ejournal" && <EJournalAuditPanel businessId={state.businessId} />}
      {tab === "cas" && <CasControlsAndDocsPanel />}
      {tab === "settings" && <TaxSettingsPanel />}
    </PageStage>
  );
}
