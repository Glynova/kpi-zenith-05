import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Boxes, Building2, Hash, Receipt, ShieldCheck, Store, Users } from "lucide-react";

import { BirSeriesSettingsPanel } from "@/components/bir-series-settings-panel";
import { ComplianceSettings } from "@/components/compliance-settings";
import { InventorySettings } from "@/components/inventory-settings";
import { PageHeader } from "@/components/page-header";
import { LegalEntitiesPanel } from "@/components/payroll/legal-entities-panel";
import { PayrollSchemaSetupNotice } from "@/components/payroll/payroll-schema-setup-notice";
import { ReceiptSettings } from "@/components/receipt-settings";
import { StoreTaxSetupHub, type StoreTaxSetupTab } from "@/components/store-tax-setup-hub";
import { TeamAccess } from "@/components/team-access";
import { useBusiness } from "@/lib/business-context";
import { db } from "@/lib/db";
import { isMissingSchemaTableError } from "@/lib/schema-cache-fallback";
import { useShopStore } from "@/lib/shop-store";
import {
  listLegalEntitiesWithCounts,
  type LegalEntitySummary,
} from "@/lib/payroll/legal-entity-service";
import { cn } from "@/lib/utils";

type SettingsTab =
  "profile" | "inventory" | "receipts" | "compliance" | "entities" | "bir" | "team";

type SettingsSearch = {
  tab?: string;
  sub?: StoreTaxSetupTab;
};

const VALID_TABS: readonly SettingsTab[] = [
  "profile",
  "inventory",
  "receipts",
  "compliance",
  "entities",
  "bir",
  "team",
];

function normalizeTab(raw?: string): SettingsTab {
  if (!raw) return "profile";
  if (raw === "tax" || raw === "store-tax") return "profile";
  if (raw === "receipt") return "receipts";
  if (raw === "legal-entities") return "entities";
  return (VALID_TABS as readonly string[]).includes(raw) ? (raw as SettingsTab) : "profile";
}

function normalizeStoreTaxSub(raw?: string): StoreTaxSetupTab {
  if (raw === "receipt" || raw === "compliance") return raw;
  return "profile";
}

const SETTINGS_TABS: { id: SettingsTab; label: string; icon: typeof Store }[] = [
  { id: "profile", label: "Store & Tax", icon: Store },
  { id: "inventory", label: "Inventory", icon: Boxes },
  { id: "receipts", label: "Receipts", icon: Receipt },
  { id: "compliance", label: "Compliance", icon: ShieldCheck },
  { id: "entities", label: "Legal entities", icon: Building2 },
  { id: "bir", label: "BIR series", icon: Hash },
  { id: "team", label: "Team", icon: Users },
];

export const Route = createFileRoute("/_authenticated/_shell/settings")({
  validateSearch: (search: Record<string, unknown>): SettingsSearch => ({
    tab: typeof search.tab === "string" ? search.tab : undefined,
    sub:
      search.sub === "profile" || search.sub === "receipt" || search.sub === "compliance"
        ? search.sub
        : undefined,
  }),
  component: SettingsHubPage,
});

function SettingsHubPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { business, businessId, isAdmin, role } = useBusiness();
  const { state } = useShopStore();

  const activeTab = normalizeTab(search.tab);
  const activeSub = normalizeStoreTaxSub(search.sub);
  const resolvedBusinessId = businessId ?? state.businessId ?? null;
  const canManage = isAdmin || role === "owner" || role === "admin";

  const [entities, setEntities] = useState<LegalEntitySummary[]>([]);
  const [entitiesLoading, setEntitiesLoading] = useState(false);
  const [entitiesError, setEntitiesError] = useState<string | null>(null);
  const [entitiesSchemaMissing, setEntitiesSchemaMissing] = useState(false);
  const [entitiesRefreshKey, setEntitiesRefreshKey] = useState(0);

  useEffect(() => {
    if (activeTab !== "entities" || !resolvedBusinessId) return;
    let cancelled = false;
    setEntitiesLoading(true);
    setEntitiesError(null);
    setEntitiesSchemaMissing(false);
    listLegalEntitiesWithCounts(db as never, resolvedBusinessId)
      .then((rows) => {
        if (!cancelled) setEntities(rows);
      })
      .catch((err) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : String(err);
        if (isMissingSchemaTableError(err, "legal_entities")) {
          setEntitiesSchemaMissing(true);
        } else {
          setEntitiesError(message);
        }
      })
      .finally(() => {
        if (!cancelled) setEntitiesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, resolvedBusinessId, entitiesRefreshKey]);

  function selectTab(next: SettingsTab) {
    void navigate({
      to: "/settings",
      search: next === "profile" ? {} : { tab: next },
      replace: true,
    });
  }

  function handleStoreTaxSubChange(next: StoreTaxSetupTab) {
    void navigate({
      to: "/settings",
      search: { tab: "profile", sub: next },
      replace: true,
    });
  }

  return (
    <div className="shop-page-gutter space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your store profile, tax compliance, inventory rules, legal entities, document numbering, and team."
      />

      <nav
        aria-label="Settings sections"
        className="flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap"
      >
        {SETTINGS_TABS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[10px] border px-3.5 text-sm font-semibold transition",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-xs"
                  : "border-border bg-card text-foreground hover:bg-muted/60",
              )}
            >
              <Icon className="size-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {activeTab === "profile" && (
        <StoreTaxSetupHub
          initialTab={activeSub}
          onBack={() => void navigate({ to: "/dashboard" })}
          onTabChange={handleStoreTaxSubChange}
        />
      )}

      {activeTab === "inventory" && <InventorySettings />}

      {activeTab === "receipts" && <ReceiptSettings />}

      {activeTab === "compliance" && <ComplianceSettings />}

      {activeTab === "entities" &&
        (entitiesSchemaMissing ? (
          <PayrollSchemaSetupNotice
            canManage={canManage}
            retrying={entitiesLoading}
            onRetry={() => setEntitiesRefreshKey((k) => k + 1)}
          />
        ) : (
          <LegalEntitiesPanel
            businessId={resolvedBusinessId}
            canManage={canManage}
            userRole={role}
            fallbackBusinessName={business?.name ?? state.shopName}
            fallbackCountry={null}
            fallbackCurrency={state.currencyCode || undefined}
            entities={entities}
            loading={entitiesLoading}
            loadError={entitiesError}
            onRetry={() => setEntitiesRefreshKey((k) => k + 1)}
            onEntitiesChanged={setEntities}
            onMutated={() => setEntitiesRefreshKey((k) => k + 1)}
          />
        ))}

      {activeTab === "bir" && (
        <BirSeriesSettingsPanel
          businessId={resolvedBusinessId}
          onBack={() => selectTab("profile")}
        />
      )}

      {activeTab === "team" &&
        (resolvedBusinessId ? (
          <TeamAccess businessId={resolvedBusinessId} canManage={canManage} />
        ) : (
          <div className="shop-card p-6 text-sm text-muted-foreground">
            Select or create a business workspace to manage team access.
          </div>
        ))}
    </div>
  );
}
