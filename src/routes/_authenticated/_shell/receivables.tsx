import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";

import {
  InlineStatus,
  KpiStrip,
  LedgerRow,
  LedgerSurface,
  SegmentedBar,
} from "@/components/financial-ui";
import { BackHeader, PageStage, ShopLoadingState } from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { PhCwtCollectionModal } from "@/components/tax/cwt-collection-modal";
import { usePhTaxConfig } from "@/components/tax/ewt-calculator-card";
import { useShopStore, type ShopCustomer } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/receivables")({
  component: OwedToYouPage,
});

export function OwedToYouPage() {
  const { state, loading, collectCustomerBalance, addCustomPaymentMethod, formatPhp } =
    useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { isPhilippines, isCompanyVatRegistered, atcs } = usePhTaxConfig(
    state.businessId,
    state.country,
  );
  const [bucket, setBucket] = useState<"all" | "1-30" | "30+">("all");
  const [collectingFor, setCollectingFor] = useState<ShopCustomer | null>(null);

  if (loading) {
    return <ShopLoadingState label="Loading receivables..." />;
  }

  const owing = state.customers.filter((c) => c.balanceOwed > 0);
  const totalOwed = owing.reduce((s, c) => s + c.balanceOwed, 0);
  const overdue30Plus = owing.filter((c) => c.daysOverdue > 30);
  const totalOverdue30Plus = overdue30Plus.reduce((s, c) => s + c.balanceOwed, 0);

  const filtered = owing.filter((c) => {
    if (bucket === "1-30") return c.daysOverdue <= 30;
    if (bucket === "30+") return c.daysOverdue > 30;
    return true;
  });

  return (
    <PageStage size="balanced">
      <BackHeader title="Owed to you" backTo="/money" />

      <ReadOnlyUpgradeNotice actionLabel="collect customer balances" />

      <KpiStrip
        columns={3}
        items={[
          {
            id: "total-owed",
            label: "Total waiting to collect",
            value: formatPhp(totalOwed),
            tone: totalOwed > 0 ? "warning" : "muted",
          },
          {
            id: "customers-count",
            label: "Customers with balances",
            value: String(owing.length),
          },
          {
            id: "overdue-30",
            label: "Over 30 days overdue",
            value: formatPhp(totalOverdue30Plus),
            meta: `${overdue30Plus.length} accounts`,
            tone: totalOverdue30Plus > 0 ? "danger" : "muted",
          },
        ]}
      />

      <SegmentedBar
        value={bucket}
        onChange={setBucket}
        options={[
          { id: "all", label: `All ${owing.length}` },
          { id: "1-30", label: "1 to 30 days late" },
          { id: "30+", label: "Over 30 days late" },
        ]}
      />

      <LedgerSurface divided>
        {filtered.length === 0 ? (
          <div className="p-8 text-center">
            <h2 className="text-base font-semibold text-foreground">Nobody owes anything</h2>
          </div>
        ) : (
          filtered.map((cust) => (
            <LedgerRow
              key={cust.id}
              onClick={isReadOnly ? undefined : () => setCollectingFor(cust)}
              leading={
                <span className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-muted/40 text-xs font-semibold text-foreground">
                  {cust.name
                    .split(" ")
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join("")
                    .toUpperCase()}
                </span>
              }
              title={cust.name}
              subtitle={`${cust.daysOverdue} days ago · Last visit ${cust.lastVisit}${
                isPhilippines && cust.isWithholdingAgent ? " · WHT Agent" : ""
              }`}
              trailing={
                <InlineStatus tone={cust.daysOverdue > 30 ? "danger" : "warning"}>
                  {formatPhp(cust.balanceOwed)}
                  {isReadOnly ? "" : " · Collect"}
                </InlineStatus>
              }
              showChevron={!isReadOnly}
            />
          ))
        )}
      </LedgerSurface>

      {collectingFor && state.businessId && (
        <PhCwtCollectionModal
          open={Boolean(collectingFor)}
          onClose={() => setCollectingFor(null)}
          sourceType="ar_collection"
          customerId={collectingFor.id}
          customerName={collectingFor.name}
          customerTin={collectingFor.tin}
          grossAmountDue={collectingFor.balanceOwed}
          defaultAtcCode={collectingFor.defaultCwtAtc}
          defaultSubjectToCwt={Boolean(collectingFor.isWithholdingAgent)}
          isPhilippines={isPhilippines}
          isCompanyVatRegistered={isCompanyVatRegistered}
          atcs={atcs}
          businessId={state.businessId}
          actorEmail={state.userEmail}
          currencyLabel={state.currency}
          formatMoney={formatPhp}
          paymentMethods={state.paymentMethods}
          onAddPaymentMethod={addCustomPaymentMethod}
          onComplete={async (res) => {
            await collectCustomerBalance(collectingFor.id, res.grossSettled);
          }}
        />
      )}
    </PageStage>
  );
}
