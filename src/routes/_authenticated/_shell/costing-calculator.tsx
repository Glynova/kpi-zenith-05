import { createFileRoute } from "@tanstack/react-router";

import { ProductCostingCalculator } from "@/components/landing/product-costing-calculator";
import { BackHeader } from "@/components/shop-ui";
import { resolveSupportedCostingCurrency } from "@/lib/business-costing";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/costing-calculator")({
  component: CostingCalculatorPage,
});

function CostingCalculatorPage() {
  const { state } = useShopStore();
  const initialCurrency = resolveSupportedCostingCurrency(state.currencyCode || state.currency);
  const storageKey = state.businessId
    ? `daraven:costing-calculator:${state.businessId}:v1`
    : "daraven:costing-calculator:v1";

  return (
    <div className="min-w-0 space-y-5">
      <BackHeader
        title="Costing Calculator"
        subtitle="Price items clearly with profit, tax, and fee estimates."
        backTo="/more"
      />

      <section className="shop-card min-w-0 rounded-2xl p-4 sm:p-6">
        <ProductCostingCalculator
          idPrefix="workspace-costing"
          surface="workspace"
          defaultPreset="retail"
          initialCurrency={initialCurrency}
          storageKey={storageKey}
        />
      </section>
    </div>
  );
}
