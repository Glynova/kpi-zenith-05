import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarCheck,
  FileSpreadsheet,
  Landmark,
  MailCheck,
  Receipt,
  Scale,
  Send,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, KpiStrip, LedgerRow, LedgerSurface } from "@/components/financial-ui";
import { ActionBar, BackHeader, PageStage, ShopLoadingState } from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { Button } from "@/components/ui/button";
import {
  BooksOfAccountsPanel,
  CasControlsAndDocsPanel,
  EisQueuePanel,
  ExemptionCertificatesPanel,
  IafExportPanel,
  ReliefSlspPanel,
  ReturnsAndPeriodsPanel,
  StatusChangeNotice,
  useTaxHubDatasets,
  Vendors1099Panel,
} from "@/components/tax/tax-hub-panels";
import { WithholdingCompliancePanel } from "@/components/tax/withholding-compliance-panel";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { resolveCountryPackVariant } from "@/lib/tax/packs";
import { computeMonthlyTaxSummary, formatTaxCurrency } from "@/lib/tax/reporting";
import type { TaxHubTileDef, TaxHubTileTargetView } from "@/lib/tax/types";

export const Route = createFileRoute("/_authenticated/_shell/tax")({
  component: ReceiptsAndTaxPage,
});

type TaxHubView = "hub" | "summary" | "senior" | "accountant" | TaxHubTileTargetView;

function renderTileIcon(iconKey: TaxHubTileDef["iconKey"]) {
  if (iconKey === "books") return <BookOpen className="size-4" />;
  if (iconKey === "returns") return <Landmark className="size-4" />;
  if (iconKey === "relief" || iconKey === "iaf") return <FileSpreadsheet className="size-4" />;
  if (iconKey === "eis") return <Send className="size-4" />;
  if (iconKey === "exemptions") return <ShieldCheck className="size-4" />;
  if (iconKey === "vendors") return <Users className="size-4" />;
  return <ShieldCheck className="size-4" />;
}

function ReceiptsAndTaxPage() {
  const navigate = useNavigate();
  const { state, loading, saveShopSettings } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { query, activeProfile, activePack, frozenInvoices, statusBanner } = useTaxHubDatasets();
  const [view, setView] = useState<TaxHubView>("hub");
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [accEmail, setAccEmail] = useState(state.accountantEmail);
  const [accNote, setAccNote] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading || query.isLoading || !activeProfile) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Receipts and tax" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const variant = resolveCountryPackVariant(
    activeProfile.countryCode,
    activeProfile.taxStatus,
    activeProfile,
  );

  const monthlySummary = computeMonthlyTaxSummary({
    invoices: frozenInvoices,
    month: selectedMonth,
    activeProfile,
    statusChangeBanner: statusBanner,
    currencyCodeOverride: activePack.currencyCode,
  });

  const seniorSales = state.sales.filter(
    (s) =>
      s.status !== "Refunded" &&
      (s.discountLabel?.toLowerCase().includes("senior") ||
        s.discountLabel?.toLowerCase().includes("pwd")),
  );

  if (view === "books") {
    const meta = variant.hub.subViews.books;
    return (
      <PageStage size="wide">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <BooksOfAccountsPanel />
      </PageStage>
    );
  }

  if (view === "returns") {
    const meta = variant.hub.subViews.returns;
    return (
      <PageStage size="wide">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <ReturnsAndPeriodsPanel />
      </PageStage>
    );
  }

  if (view === "relief") {
    const meta = variant.hub.subViews.relief;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <ReliefSlspPanel />
      </PageStage>
    );
  }

  if (view === "eis") {
    const meta = variant.hub.subViews.eis;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <EisQueuePanel />
      </PageStage>
    );
  }

  if (view === "cas") {
    const meta = variant.hub.subViews.cas;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <CasControlsAndDocsPanel />
      </PageStage>
    );
  }

  if (view === "iaf") {
    const meta = variant.hub.subViews.iaf;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <IafExportPanel />
      </PageStage>
    );
  }

  if (view === "exemptions") {
    const meta = variant.hub.subViews.exemptions;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <ExemptionCertificatesPanel />
      </PageStage>
    );
  }

  if (view === "vendors_1099") {
    const meta = variant.hub.subViews.vendors_1099;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <Vendors1099Panel />
      </PageStage>
    );
  }

  if (view === "withholding") {
    const meta = variant.hub.subViews.withholding;
    return (
      <PageStage size="wide">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <WithholdingCompliancePanel />
      </PageStage>
    );
  }

  /* Tax summary */
  if (view === "summary") {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const totalLabel =
      selectedMonth === currentMonth ? "Total sales this month" : `Total sales (${selectedMonth})`;

    return (
      <PageStage size="balanced">
        <BackHeader
          title="Tax summary"
          subtitle={monthlySummary.subtitle}
          onBack={() => setView("hub")}
          right={
            <label className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
              Month
              <input
                type="month"
                aria-label="Tax summary month"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value);
                }}
                className="h-9 rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
            </label>
          }
        />

        <div className="space-y-4">
          <StatusChangeNotice banner={statusBanner} />

          <KpiStrip
            columns={2}
            items={[
              {
                id: "total-sales",
                label: totalLabel,
                value: formatTaxCurrency(monthlySummary.totalSales, monthlySummary.currencyCode),
              },
              {
                id: "tax-profile-status",
                label: "Tax regime & ID",
                value: monthlySummary.statusLabel,
                meta: `${monthlySummary.taxIdLabel} ${monthlySummary.taxIdValue}`,
              },
            ]}
          />

          <LedgerSurface divided>
            {monthlySummary.rows.map((row) => (
              <LedgerRow
                key={row.key}
                title={row.label}
                trailing={
                  <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {formatTaxCurrency(row.amount, monthlySummary.currencyCode)}
                  </span>
                }
              />
            ))}
          </LedgerSurface>

          <ActionBar>
            <Button
              type="button"
              onClick={() => setView("accountant")}
              className="h-10 rounded-lg px-4 text-sm font-semibold"
            >
              Send to my accountant
            </Button>
          </ActionBar>
        </div>
      </PageStage>
    );
  }

  /* Senior and PWD log (PH only) */
  if (view === "senior" && variant.hub.showSeniorPwdLog) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Senior and PWD log" onBack={() => setView("hub")} />
        {seniorSales.length === 0 ? (
          <LedgerSurface className="p-8 text-center">
            <h2 className="font-display text-base font-semibold text-foreground">
              No Senior or PWD discounts yet
            </h2>
          </LedgerSurface>
        ) : (
          <LedgerSurface divided>
            {seniorSales.map((sale) => {
              const matchedInvoice = frozenInvoices.find((inv) => inv.id === sale.id);
              const displayInvoiceNo = matchedInvoice?.invoiceNo ?? sale.receiptNo;
              return (
                <LedgerRow
                  key={sale.id}
                  title={sale.customerName}
                  subtitle={`ID: ${sale.discountIdNumber || "Not recorded"} · Invoice ${displayInvoiceNo}`}
                  trailing={
                    <InlineStatus tone="nominal">
                      -{formatTaxCurrency(sale.discountAmount, activePack.currencyCode)}
                    </InlineStatus>
                  }
                />
              );
            })}
          </LedgerSurface>
        )}
      </PageStage>
    );
  }

  /* Send to my accountant */
  if (view === "accountant") {
    const meta = variant.hub.subViews.accountant;
    return (
      <PageStage size="narrow">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <ReadOnlyUpgradeNotice actionLabel="update accountant delivery settings" />
        <LedgerSurface className="space-y-4 p-5">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Accountant email</label>
            <input
              type="email"
              disabled={isReadOnly || busy}
              value={accEmail}
              onChange={(e) => setAccEmail(e.target.value)}
              placeholder="accountant@example.com"
              className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Note</label>
            <textarea
              rows={3}
              disabled={isReadOnly || busy}
              value={accNote}
              onChange={(e) => setAccNote(e.target.value)}
              placeholder="Notes for your accountant (optional)"
              className="mt-1 w-full rounded-lg border border-border bg-input-bg p-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
          </div>
        </LedgerSurface>
        <ActionBar>
          <Button
            type="button"
            disabled={isReadOnly || busy || !accEmail.trim()}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            className="h-10 rounded-lg px-4 text-sm font-semibold"
            onClick={async () => {
              if (isReadOnly) {
                toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                return;
              }
              setBusy(true);
              try {
                await saveShopSettings({ accountantEmail: accEmail.trim() });
                toast.success(`Saved accountant email (${accEmail.trim()}).`);
                setView("hub");
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : "Could not save accountant email.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <MailCheck className="mr-1.5 size-4" />
            Save &amp; prepare pack
          </Button>
        </ActionBar>
      </PageStage>
    );
  }

  /* Receipts and tax hub */
  return (
    <PageStage size="balanced">
      <BackHeader
        title="Receipts and tax"
        backTo="/more"
        right={
          <button
            type="button"
            onClick={() => navigate({ to: "/settings", search: { tab: "tax" } })}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <Scale className="size-3.5 text-muted-foreground" />
            Tax settings
          </button>
        }
      />

      <div className="space-y-4">
        <StatusChangeNotice banner={statusBanner} />

        <div className="grid gap-5 md:grid-cols-2 md:items-start">
          <section className="space-y-2">
            <h2 className="px-1 text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">
              {variant.hub.leftColumnTitle}
            </h2>
            <LedgerSurface divided>
              <LedgerRow
                onClick={() => navigate({ to: "/daily-close" })}
                leading={<CalendarCheck className="size-4" />}
                title="Close the day"
                trailing={<InlineStatus tone="warning">Ready</InlineStatus>}
                showChevron
              />
              <LedgerRow
                onClick={() => navigate({ to: "/sales" })}
                leading={<Receipt className="size-4" />}
                title="Today's receipts"
                subtitle={`${state.sales.length} recent sales`}
                showChevron
              />
              <LedgerRow
                onClick={() => setView("summary")}
                leading={<FileSpreadsheet className="size-4" />}
                title="Tax summary"
                showChevron
              />
              {variant.hub.showSeniorPwdLog && (
                <LedgerRow
                  onClick={() => setView("senior")}
                  leading={<UserCheck className="size-4" />}
                  title="Senior and PWD log"
                  subtitle={`${seniorSales.length} discounted receipts`}
                  showChevron
                />
              )}
              <LedgerRow
                onClick={() => setView("accountant")}
                leading={<MailCheck className="size-4" />}
                title="Send to my accountant"
                subtitle={state.accountantEmail || undefined}
                showChevron
              />
            </LedgerSurface>
          </section>

          <section className="space-y-2">
            <h2 className="px-1 text-xs font-medium uppercase tracking-[0.06em] text-muted-foreground">
              {variant.hub.rightColumnTitle}
            </h2>
            <LedgerSurface divided>
              {variant.hub.rightTiles.map((tile) => (
                <LedgerRow
                  key={tile.id}
                  onClick={() => setView(tile.targetView)}
                  leading={renderTileIcon(tile.iconKey)}
                  title={tile.title}
                  showChevron
                />
              ))}
            </LedgerSurface>
          </section>
        </div>
      </div>
    </PageStage>
  );
}
