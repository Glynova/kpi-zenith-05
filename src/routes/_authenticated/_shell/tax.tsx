import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  BarChart3,
  BookOpen,
  Briefcase,
  CalendarCheck,
  Check,
  ChevronRight,
  Copy,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Globe2,
  Landmark,
  Mail,
  Send,
  Settings2,
  Share2,
  ShieldCheck,
  User,
  UserCheck,
  Users,
  X,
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
import { EJournalAuditPanel } from "@/components/tax/ejournal-audit-panel";
import { GlobalGstPanel } from "@/components/tax/global-gst-panel";
import { WithholdingCompliancePanel } from "@/components/tax/withholding-compliance-panel";
import { getCountryConfig, inferCountryIsoFromProfile } from "@/data/countries";
import { csvTextCell } from "@/lib/csv-escape";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import {
  formatMoneyInCurrency,
  getActiveCurrencyCode,
  resolveCountryCompliance,
} from "@/lib/tax/compliance-packs";
import { resolveCountryPackVariant } from "@/lib/tax/packs";
import { computeMonthlyTaxSummary, formatTaxCurrency } from "@/lib/tax/reporting";
import type { TaxHubTileDef, TaxHubTileTargetView } from "@/lib/tax/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/tax")({
  component: ReportsAndTaxPage,
});

type TaxHubView =
  | "hub"
  | "summary"
  | "today"
  | "ejournal"
  | "global-gst"
  | "senior"
  | "accountant"
  | TaxHubTileTargetView;
type ReportsMode = "owner" | "accountant";

function renderTileIcon(iconKey: TaxHubTileDef["iconKey"]) {
  if (iconKey === "books") return <BookOpen className="size-4" />;
  if (iconKey === "returns") return <Landmark className="size-4" />;
  if (iconKey === "relief" || iconKey === "iaf") return <FileSpreadsheet className="size-4" />;
  if (iconKey === "eis") return <Send className="size-4" />;
  if (iconKey === "exemptions") return <ShieldCheck className="size-4" />;
  if (iconKey === "vendors") return <Users className="size-4" />;
  return <ShieldCheck className="size-4" />;
}

function getModeStorageKey(userKey: string) {
  return `daraven:reports-tax-mode:${userKey}`;
}

function ReportsAndTaxPage() {
  const navigate = useNavigate();
  const { state, loading, saveShopSettings } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { query, activeProfile, activePack, frozenInvoices, statusBanner } = useTaxHubDatasets();

  const userStorageKey = state.userEmail || state.businessId || "default";
  const [mode, setMode] = useState<ReportsMode>(() => {
    if (typeof window === "undefined") return "owner";
    try {
      const saved = window.localStorage.getItem(getModeStorageKey(userStorageKey));
      return saved === "accountant" ? "accountant" : "owner";
    } catch {
      return "owner";
    }
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const saved = window.localStorage.getItem(getModeStorageKey(userStorageKey));
      if (saved === "accountant" || saved === "owner") {
        setMode(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, [userStorageKey]);

  function handleModeChange(next: ReportsMode) {
    setMode(next);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(getModeStorageKey(userStorageKey), next);
      } catch {
        // ignore storage errors
      }
    }
  }

  const [view, setView] = useState<TaxHubView>("hub");
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [shareOpen, setShareOpen] = useState(false);
  const [accEmail, setAccEmail] = useState(state.accountantEmail);
  const [accNote, setAccNote] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.accountantEmail && !accEmail) {
      setAccEmail(state.accountantEmail);
    }
  }, [state.accountantEmail, accEmail]);

  const resolvedIso = inferCountryIsoFromProfile(activeProfile);
  const activeCountry = getCountryConfig(resolvedIso);
  const compliancePack = resolveCountryCompliance(activeCountry);
  const activeCurrency = getActiveCurrencyCode(
    activeProfile,
    state.currencyCode || activeCountry.currencyCode,
  );

  // Today's sales snapshot (in active store currency)
  const todayStats = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const activeSales = state.sales.filter((s) => {
      if (s.status === "Refunded") return false;
      const created = String(s.createdAt ?? "").slice(0, 10);
      return created === todayPrefix;
    });
    const gross = activeSales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
    const discounts = activeSales.reduce((sum, s) => sum + (Number(s.discountAmount) || 0), 0);
    const byMethod = new Map<string, number>();
    for (const s of activeSales) {
      const m = s.method || "Other";
      byMethod.set(m, (byMethod.get(m) ?? 0) + (Number(s.total) || 0));
    }
    return {
      count: activeSales.length,
      gross,
      discounts,
      byMethod: Array.from(byMethod.entries()).sort((a, b) => b[1] - a[1]),
      allRecentCount: state.sales.length,
    };
  }, [state.sales]);

  if (loading || query.isLoading || !activeProfile) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Reports & Tax" backTo="/more" />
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
    currencyCodeOverride: activeCurrency,
  });

  const seniorSales = state.sales.filter(
    (s) =>
      s.status !== "Refunded" &&
      (s.discountLabel?.toLowerCase().includes("senior") ||
        s.discountLabel?.toLowerCase().includes("pwd")),
  );

  // Filter Accountant Mode tools strictly by active country + 6-engine compliance resolver
  const accountantTiles = variant.hub.rightTiles.filter((tile) => {
    const tools = compliancePack.accountingTools;
    if (tile.targetView === "eis") return tools.showBirEis || tools.showInvoiceNow;
    if (tile.targetView === "relief") return tools.showRelief;
    if (tile.targetView === "withholding") return tools.showWithholding;
    if (tile.targetView === "iaf") return tools.showIaf;
    if (tile.targetView === "exemptions") return tools.showUsExemptions;
    if (tile.targetView === "vendors_1099") return tools.showUs1099;
    return true;
  });

  function buildShareSummaryText() {
    const lines = [
      `${state.shopName || "My Shop"} — Sales & Tax Report (${selectedMonth})`,
      `Country: ${activeCountry.name} (${activeCountry.code}) | Engine: ${compliancePack.engineLabel} | Currency: ${activeCurrency}`,
      `Total Sales: ${formatMoneyInCurrency(monthlySummary.totalSales, activeCurrency)}`,
      `Today's Sales: ${formatMoneyInCurrency(todayStats.gross, activeCurrency)} (${todayStats.count} transactions)`,
      ...monthlySummary.rows.map(
        (r) => `${r.label}: ${formatMoneyInCurrency(r.amount, activeCurrency)}`,
      ),
      accNote.trim() ? `\nNote: ${accNote.trim()}` : "",
      typeof window !== "undefined" ? `\nOpen in workspace: ${window.location.origin}/tax` : "",
    ];
    return lines.filter(Boolean).join("\n");
  }

  function handleDownloadBundleCsv() {
    const rows: string[] = [
      ["Section", "Label", "Currency", "Amount"].map(csvTextCell).join(","),
      ["Store", state.shopName || "My Shop", activeCurrency, ""].map(csvTextCell).join(","),
      ["Period", selectedMonth, activeCurrency, ""].map(csvTextCell).join(","),
      ["Summary", "Total Sales", activeCurrency, monthlySummary.totalSales.toFixed(2)]
        .map(csvTextCell)
        .join(","),
      [
        "Today",
        `Today's Sales (${todayStats.count} txns)`,
        activeCurrency,
        todayStats.gross.toFixed(2),
      ]
        .map(csvTextCell)
        .join(","),
      ...monthlySummary.rows.map((r) =>
        ["Tax Summary", r.label, activeCurrency, r.amount.toFixed(2)].map(csvTextCell).join(","),
      ),
    ];

    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `reports-tax-${selectedMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded reports-tax-${selectedMonth}.csv`);
  }

  async function handleCopyShareLink() {
    const text = buildShareSummaryText();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLink(true);
      toast.success("Report summary & link copied.");
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error("Copy blocked by browser — select the summary text below to copy.");
    }
  }

  async function handleSendEmailShare() {
    const trimmed = accEmail.trim();
    if (!trimmed) {
      toast.error("Enter your accountant's email address first.");
      return;
    }
    setBusy(true);
    try {
      if (!isReadOnly) {
        await saveShopSettings({ accountantEmail: trimmed });
      }
      const subject = encodeURIComponent(
        `${state.shopName || "Store"} — Sales & Tax Report (${selectedMonth})`,
      );
      const body = encodeURIComponent(buildShareSummaryText());
      const mailtoLink = `mailto:${encodeURIComponent(trimmed)}?subject=${subject}&body=${body}`;
      toast.success(`Saved ${trimmed}. Opening email draft...`);
      const anchor = document.createElement("a");
      anchor.href = mailtoLink;
      anchor.click();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not prepare accountant email.");
    } finally {
      setBusy(false);
    }
  }

  /* Sub-views (Accountant panels) */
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

  if (view === "relief" && compliancePack.accountingTools.showRelief) {
    const meta = variant.hub.subViews.relief;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <ReliefSlspPanel />
      </PageStage>
    );
  }

  if (
    view === "eis" &&
    (compliancePack.accountingTools.showBirEis || compliancePack.accountingTools.showInvoiceNow)
  ) {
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

  if (view === "global-gst") {
    return (
      <PageStage size="wide">
        <BackHeader
          title="Global GST & Indirect Tax Engine"
          subtitle="Exact decimal registry, registrations, rate governance & accounting preview"
          onBack={() => setView("hub")}
        />
        <GlobalGstPanel
          businessId={state.businessId}
          initialCountryCode={activeCountry.code}
          userEmail={state.userEmail || "admin@daraven.local"}
        />
      </PageStage>
    );
  }

  if (view === "ejournal") {
    return (
      <PageStage size="wide">
        <BackHeader
          title="E-Journal & Series Audit Trail"
          subtitle="Read-only invoice issuance, payment, void, and reprint log"
          onBack={() => setView("hub")}
        />
        <EJournalAuditPanel businessId={state.businessId} />
      </PageStage>
    );
  }

  if (view === "iaf" && compliancePack.accountingTools.showIaf) {
    const meta = variant.hub.subViews.iaf;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <IafExportPanel />
      </PageStage>
    );
  }

  if (view === "exemptions" && compliancePack.accountingTools.showUsExemptions) {
    const meta = variant.hub.subViews.exemptions;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <ExemptionCertificatesPanel />
      </PageStage>
    );
  }

  if (view === "vendors_1099" && compliancePack.accountingTools.showUs1099) {
    const meta = variant.hub.subViews.vendors_1099;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <Vendors1099Panel />
      </PageStage>
    );
  }

  if (view === "withholding" && compliancePack.accountingTools.showWithholding) {
    const meta = variant.hub.subViews.withholding;
    return (
      <PageStage size="wide">
        <BackHeader title={meta.title} onBack={() => setView("hub")} />
        <WithholdingCompliancePanel />
      </PageStage>
    );
  }

  /* Today's Sales Summary (Owner-friendly snapshot) */
  if (view === "today") {
    return (
      <PageStage size="balanced">
        <BackHeader
          title="Today's Sales Summary"
          subtitle={`${activeCountry.flag} ${activeCountry.name} · ${activeCurrency}`}
          onBack={() => setView("hub")}
        />
        <div className="space-y-4">
          <KpiStrip
            columns={2}
            items={[
              {
                id: "today-gross",
                label: "Sales today",
                value: formatMoneyInCurrency(todayStats.gross, activeCurrency),
                meta: `${todayStats.count} transaction${todayStats.count === 1 ? "" : "s"}`,
              },
              {
                id: "today-discounts",
                label: "Discounts today",
                value: formatMoneyInCurrency(todayStats.discounts, activeCurrency),
              },
            ]}
          />

          <LedgerSurface divided>
            {todayStats.byMethod.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                No completed sales recorded yet today.
              </div>
            ) : (
              todayStats.byMethod.map(([method, amount]) => (
                <LedgerRow
                  key={method}
                  title={method}
                  trailing={
                    <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {formatMoneyInCurrency(amount, activeCurrency)}
                    </span>
                  }
                />
              ))
            )}
          </LedgerSurface>

          <ActionBar>
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate({ to: "/sales" })}
              className="min-h-[44px] rounded-xl px-4 text-sm font-medium"
            >
              Open Sales History
            </Button>
            <Button
              type="button"
              onClick={() => setView("summary")}
              className="min-h-[44px] rounded-xl px-4 text-sm font-semibold"
            >
              Monthly Tax Summary
            </Button>
          </ActionBar>
        </div>
      </PageStage>
    );
  }

  /* Monthly Tax Summary */
  if (view === "summary") {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const totalLabel =
      selectedMonth === currentMonth ? "Total sales this month" : `Total sales (${selectedMonth})`;

    return (
      <PageStage size="balanced">
        <BackHeader
          title="Tax Summary"
          subtitle={`${activeCountry.flag} ${activeCountry.name} · ${activeCurrency}`}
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
                className="min-h-[40px] rounded-lg border border-border bg-input-bg px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
                value: formatTaxCurrency(monthlySummary.totalSales, activeCurrency),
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
                    {formatTaxCurrency(row.amount, activeCurrency)}
                  </span>
                }
              />
            ))}
          </LedgerSurface>

          <ActionBar>
            <Button
              type="button"
              onClick={() => setShareOpen(true)}
              className="min-h-[44px] rounded-xl px-4 text-sm font-semibold"
            >
              <Share2 className="mr-1.5 size-4" />
              Share Report with Accountant
            </Button>
          </ActionBar>
        </div>
      </PageStage>
    );
  }

  /* Senior and PWD log (PH only) */
  if (view === "senior" && compliancePack.accountingTools.showSeniorPwdLog) {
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
                      -{formatTaxCurrency(sale.discountAmount, activeCurrency)}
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

  /* Legacy accountant direct sub-view */
  if (view === "accountant") {
    return (
      <PageStage size="narrow">
        <BackHeader title="Share Report with Accountant" onBack={() => setView("hub")} />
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
              className="mt-1 min-h-[44px] w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Note (optional)</label>
            <textarea
              rows={3}
              disabled={isReadOnly || busy}
              value={accNote}
              onChange={(e) => setAccNote(e.target.value)}
              placeholder="Add context for your accountant"
              className="mt-1 w-full rounded-xl border border-border bg-input-bg p-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
          </div>
        </LedgerSurface>
        <ActionBar>
          <Button
            type="button"
            disabled={isReadOnly || busy || !accEmail.trim()}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            className="min-h-[44px] rounded-xl px-4 text-sm font-semibold"
            onClick={() => void handleSendEmailShare()}
          >
            <Mail className="mr-1.5 size-4" />
            Save &amp; email summary
          </Button>
        </ActionBar>
      </PageStage>
    );
  }

  /* Main Reports & Tax Hub */
  return (
    <PageStage size="balanced">
      <BackHeader
        title="Reports & Tax"
        subtitle={`${activeCountry.flag} ${activeCountry.name} · ${activeCurrency}`}
        backTo="/more"
        right={
          <button
            type="button"
            onClick={() =>
              navigate({
                to: "/settings/store-tax" as never,
                search: { tab: "profile" } as never,
              })
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Settings2 className="size-3.5 text-muted-foreground" />
            Store &amp; Tax Setup
          </button>
        }
      />

      <div className="space-y-5">
        <StatusChangeNotice banner={statusBanner} />

        {/* Owner View / Accountant Mode Segmented Switcher */}
        <div
          role="tablist"
          aria-label="Reports view mode"
          className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-muted/40 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "owner"}
            onClick={() => handleModeChange("owner")}
            className={cn(
              "inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors",
              mode === "owner"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <User className="size-4 shrink-0" />
            Owner View
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "accountant"}
            onClick={() => handleModeChange("accountant")}
            className={cn(
              "inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors",
              mode === "accountant"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Briefcase className="size-4 shrink-0" />
            Accountant Mode
          </button>
        </div>

        {/* OWNER VIEW (DEFAULT) */}
        {mode === "owner" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3.5">
              {/* Card 1: Close the Day */}
              <button
                type="button"
                onClick={() => navigate({ to: "/daily-close" })}
                className="group flex min-h-[96px] w-full items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 text-left transition-colors hover:border-primary/40 hover:bg-muted/20"
              >
                <div className="flex min-w-0 items-start gap-4">
                  <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <CalendarCheck className="size-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">
                      Close the Day (Shift / Z-Reading)
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Count cash in the drawer, reconcile today&apos;s totals, and lock the shift.
                    </p>
                  </div>
                </div>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>

              {/* Card 2: Today's Sales Summary */}
              <button
                type="button"
                onClick={() => setView("today")}
                className="group flex min-h-[96px] w-full items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 text-left transition-colors hover:border-primary/40 hover:bg-muted/20"
              >
                <div className="flex min-w-0 items-start gap-4">
                  <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <BarChart3 className="size-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">
                      Today&apos;s Sales Summary
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {formatMoneyInCurrency(todayStats.gross, activeCurrency)} across{" "}
                      {todayStats.count} completed sale{todayStats.count === 1 ? "" : "s"} today.
                    </p>
                  </div>
                </div>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>

              {/* Card 3: Share Report with Accountant */}
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="group flex min-h-[96px] w-full items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 text-left transition-colors hover:border-primary/40 hover:bg-muted/20"
              >
                <div className="flex min-w-0 items-start gap-4">
                  <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
                    <Share2 className="size-6" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-foreground">
                      Share Report with Accountant
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {state.accountantEmail
                        ? `Email, download CSV, or copy summary link (${state.accountantEmail}).`
                        : "Send by email, download CSV bundle, or copy a shareable summary link."}
                    </p>
                  </div>
                </div>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
              <span>Need journals, tax returns, or filing exports?</span>
              <button
                type="button"
                onClick={() => handleModeChange("accountant")}
                className="font-medium text-primary hover:underline"
              >
                Switch to Accountant Mode
              </button>
            </div>
          </div>
        )}

        {/* ACCOUNTANT MODE */}
        {mode === "accountant" && (
          <div className="space-y-4">
            <section className="space-y-2">
              <h2 className="px-1 text-xs font-medium text-muted-foreground">
                Books of Accounts &amp; Tax Filings ({activeCountry.flag} {activeCountry.name} ·{" "}
                {compliancePack.engineLabel})
              </h2>
              <LedgerSurface divided>
                <LedgerRow
                  onClick={() => setView("summary")}
                  leading={<FileSpreadsheet className="size-4" />}
                  title="Monthly Tax Summary"
                  subtitle={`Live totals for ${selectedMonth} in ${activeCurrency}`}
                  showChevron
                />
                <LedgerRow
                  onClick={() => setView("global-gst")}
                  leading={<Globe2 className="size-4" />}
                  title="Global GST & Indirect Tax Engine"
                  subtitle="AU, CA, IN, NZ, SG, PK, BD & non-GST guardrails (exact BigInt math)"
                  showChevron
                />
                <LedgerRow
                  onClick={() => setView("ejournal")}
                  leading={<FileCheck2 className="size-4" />}
                  title="E-Journal & Series Audit Trail"
                  subtitle="Read-only document audit log & CSV exports"
                  showChevron
                />
                {accountantTiles.map((tile) => (
                  <LedgerRow
                    key={tile.id}
                    onClick={() => setView(tile.targetView)}
                    leading={renderTileIcon(tile.iconKey)}
                    title={tile.title}
                    subtitle={tile.subtitle}
                    showChevron
                  />
                ))}
                {compliancePack.accountingTools.showSeniorPwdLog && (
                  <LedgerRow
                    onClick={() => setView("senior")}
                    leading={<UserCheck className="size-4" />}
                    title="Senior and PWD log"
                    subtitle={`${seniorSales.length} discounted receipts`}
                    showChevron
                  />
                )}
              </LedgerSurface>
            </section>
          </div>
        )}
      </div>

      {/* SHARE REPORT WITH ACCOUNTANT MODAL */}
      {shareOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Share Report with Accountant"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          onClick={() => setShareOpen(false)}
        >
          <div
            className="w-full max-w-lg space-y-4 rounded-t-3xl border border-border bg-card p-5 shadow-xl sm:rounded-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-foreground">
                  Share Report with Accountant
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Choose a period and email, download CSV, or copy a summary link.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShareOpen(false)}
                className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Report Month</span>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => {
                    if (e.target.value) setSelectedMonth(e.target.value);
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Accountant Email</span>
                <input
                  type="email"
                  value={accEmail}
                  onChange={(e) => setAccEmail(e.target.value)}
                  placeholder="accountant@example.com"
                  className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Note (Optional)</span>
              <textarea
                rows={2}
                value={accNote}
                onChange={(e) => setAccNote(e.target.value)}
                placeholder="Any notes or reminders for your accountant..."
                className="w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] p-3 text-sm text-foreground"
              />
            </label>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Button
                type="button"
                disabled={busy || !accEmail.trim()}
                onClick={() => void handleSendEmailShare()}
                className="min-h-[44px] rounded-xl text-xs font-semibold"
              >
                <Mail className="mr-1.5 size-4" />
                Email Report
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleDownloadBundleCsv}
                className="min-h-[44px] rounded-xl text-xs font-semibold"
              >
                <Download className="mr-1.5 size-4" />
                Download CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleCopyShareLink()}
                className="min-h-[44px] rounded-xl text-xs font-semibold"
              >
                {copiedLink ? (
                  <>
                    <Check className="mr-1.5 size-4 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="mr-1.5 size-4" />
                    Copy Summary
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </PageStage>
  );
}
