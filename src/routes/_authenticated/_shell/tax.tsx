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

import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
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
import { useShopStore } from "@/lib/shop-store";
import { resolveCountryPackVariant } from "@/lib/tax/packs";
import { computeMonthlyTaxSummary, formatTaxCurrency } from "@/lib/tax/reporting";
import type { TaxHubTileDef, TaxHubTileTargetView } from "@/lib/tax/types";

export const Route = createFileRoute("/_authenticated/_shell/tax")({
  component: ReceiptsAndTaxPage,
});

type TaxHubView = "hub" | "summary" | "senior" | "accountant" | TaxHubTileTargetView;

function renderTileIcon(iconKey: TaxHubTileDef["iconKey"]) {
  if (iconKey === "books") {
    return (
      <IconTile tone="blue">
        <BookOpen className="size-5" />
      </IconTile>
    );
  }
  if (iconKey === "returns") {
    return (
      <IconTile tone="green">
        <Landmark className="size-5" />
      </IconTile>
    );
  }
  if (iconKey === "relief" || iconKey === "iaf") {
    return (
      <IconTile tone="violet">
        <FileSpreadsheet className="size-5" />
      </IconTile>
    );
  }
  if (iconKey === "eis") {
    return (
      <IconTile tone="amber">
        <Send className="size-5" />
      </IconTile>
    );
  }
  if (iconKey === "exemptions") {
    return (
      <IconTile tone="amber">
        <ShieldCheck className="size-5" />
      </IconTile>
    );
  }
  if (iconKey === "vendors") {
    return (
      <IconTile tone="blue">
        <Users className="size-5" />
      </IconTile>
    );
  }
  return (
    <IconTile tone="slate">
      <ShieldCheck className="size-5" />
    </IconTile>
  );
}

function ReceiptsAndTaxPage() {
  const navigate = useNavigate();
  const { state, loading, saveShopSettings } = useShopStore();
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
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <BooksOfAccountsPanel />
      </PageStage>
    );
  }

  if (view === "returns") {
    const meta = variant.hub.subViews.returns;
    return (
      <PageStage size="wide">
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <ReturnsAndPeriodsPanel />
      </PageStage>
    );
  }

  if (view === "relief") {
    const meta = variant.hub.subViews.relief;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <ReliefSlspPanel />
      </PageStage>
    );
  }

  if (view === "eis") {
    const meta = variant.hub.subViews.eis;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <EisQueuePanel />
      </PageStage>
    );
  }

  if (view === "cas") {
    const meta = variant.hub.subViews.cas;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <CasControlsAndDocsPanel />
      </PageStage>
    );
  }

  if (view === "iaf") {
    const meta = variant.hub.subViews.iaf;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <IafExportPanel />
      </PageStage>
    );
  }

  if (view === "exemptions") {
    const meta = variant.hub.subViews.exemptions;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <ExemptionCertificatesPanel />
      </PageStage>
    );
  }

  if (view === "vendors_1099") {
    const meta = variant.hub.subViews.vendors_1099;
    return (
      <PageStage size="balanced">
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <Vendors1099Panel />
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
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <span>Month</span>
              <input
                type="month"
                aria-label="Tax summary month"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) setSelectedMonth(e.target.value);
                }}
                className="h-9 rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
              />
            </label>
          }
        />

        <div className="space-y-4">
          <StatusChangeNotice banner={statusBanner} />

          <div className="grid gap-5 md:grid-cols-[0.88fr_1.12fr] md:items-start">
            <div className="shop-navy-card p-6">
              <p className="text-xs text-white/75">{totalLabel}</p>
              <p className="mt-1 font-display text-3xl font-extrabold tabular-nums">
                {formatTaxCurrency(monthlySummary.totalSales, monthlySummary.currencyCode)}
              </p>
              <p className="mt-1 text-xs text-[#E0A32E]">
                {monthlySummary.statusLabel} · {monthlySummary.taxIdLabel}{" "}
                {monthlySummary.taxIdValue}
              </p>
            </div>

            <div className="space-y-4">
              <GroupCard>
                {monthlySummary.rows.map((row) => (
                  <ListRow
                    key={row.key}
                    title={row.label}
                    trailing={
                      <span className="font-display font-bold tabular-nums">
                        {formatTaxCurrency(row.amount, monthlySummary.currencyCode)}
                      </span>
                    }
                  />
                ))}
              </GroupCard>

              <ActionBar>
                <PrimaryButton inline onClick={() => setView("accountant")}>
                  Send to my accountant
                </PrimaryButton>
              </ActionBar>
            </div>
          </div>
        </div>
      </PageStage>
    );
  }

  /* Senior and PWD log (PH only) */
  if (view === "senior" && variant.hub.showSeniorPwdLog) {
    return (
      <PageStage size="balanced">
        <BackHeader
          title="Senior and PWD log"
          subtitle="Keep ID numbers ready for BIR checks."
          onBack={() => setView("hub")}
        />
        {seniorSales.length === 0 ? (
          <GroupCard className="p-8 text-center">
            <p className="font-display text-lg font-bold text-foreground">
              No Senior or PWD discounts yet
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Receipts with a Senior Citizen or PWD discount appear here automatically.
            </p>
          </GroupCard>
        ) : (
          <GroupCard>
            {seniorSales.map((sale) => {
              const matchedInvoice = frozenInvoices.find((inv) => inv.id === sale.id);
              const displayInvoiceNo = matchedInvoice?.invoiceNo ?? sale.receiptNo;
              return (
                <ListRow
                  key={sale.id}
                  title={sale.customerName}
                  subtitle={`ID: ${sale.discountIdNumber || "Not recorded"} · Invoice ${displayInvoiceNo}`}
                  trailing={
                    <StatusPill tone="green">
                      -{formatTaxCurrency(sale.discountAmount, activePack.currencyCode)}
                    </StatusPill>
                  }
                />
              );
            })}
          </GroupCard>
        )}
      </PageStage>
    );
  }

  /* Send to my accountant */
  if (view === "accountant") {
    const meta = variant.hub.subViews.accountant;
    return (
      <PageStage size="narrow">
        <BackHeader title={meta.title} subtitle={meta.subtitle} onBack={() => setView("hub")} />
        <GroupCard className="space-y-4 p-5">
          <p className="text-xs text-muted-foreground">
            {variant.hub.accountantSummaryDescription}
          </p>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Accountant email</label>
            <input
              type="email"
              value={accEmail}
              onChange={(e) => setAccEmail(e.target.value)}
              placeholder="accountant@example.com"
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Note</label>
            <textarea
              rows={3}
              value={accNote}
              onChange={(e) => setAccNote(e.target.value)}
              placeholder="Notes for your accountant (optional)"
              className="mt-1 w-full rounded-2xl border border-border bg-input-bg p-3.5 text-sm text-foreground"
            />
          </div>
        </GroupCard>
        <ActionBar>
          <PrimaryButton
            inline
            disabled={busy || !accEmail.trim()}
            onClick={async () => {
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
            <MailCheck className="size-4.5" />
            Save &amp; prepare pack
          </PrimaryButton>
        </ActionBar>
      </PageStage>
    );
  }

  /* Receipts and tax hub */
  return (
    <PageStage size="balanced">
      <BackHeader
        title="Receipts and tax"
        subtitle={variant.hub.subtitleTemplate}
        backTo="/more"
        right={
          <button
            type="button"
            onClick={() => navigate({ to: "/settings", search: { tab: "tax" } })}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-secondary px-3.5 text-xs font-bold text-primary hover:opacity-90"
          >
            <Scale className="size-3.5" />
            Tax settings
          </button>
        }
      />

      <div className="space-y-4">
        <StatusChangeNotice banner={statusBanner} />

        <div className="grid gap-5 md:grid-cols-2 md:items-start">
          <section className="space-y-2">
            <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
              {variant.hub.leftColumnTitle}
            </h2>
            <GroupCard>
              <ListRow
                onClick={() => navigate({ to: "/daily-close" })}
                leading={
                  <IconTile tone="blue">
                    <CalendarCheck className="size-5" />
                  </IconTile>
                }
                title="Close the day"
                subtitle="Count drawer cash & save today's totals"
                trailing={<StatusPill tone="amber">Ready</StatusPill>}
                showChevron
              />
              <ListRow
                onClick={() => navigate({ to: "/sales" })}
                leading={
                  <IconTile tone="green">
                    <Receipt className="size-5" />
                  </IconTile>
                }
                title="Today's receipts"
                subtitle={`${state.sales.length} recent sales`}
                showChevron
              />
              <ListRow
                onClick={() => setView("summary")}
                leading={
                  <IconTile tone="violet">
                    <FileSpreadsheet className="size-5" />
                  </IconTile>
                }
                title="Tax summary"
                subtitle={variant.hub.taxSummaryTileSubtitle}
                showChevron
              />
              {variant.hub.showSeniorPwdLog && (
                <ListRow
                  onClick={() => setView("senior")}
                  leading={
                    <IconTile tone="amber">
                      <UserCheck className="size-5" />
                    </IconTile>
                  }
                  title="Senior and PWD log"
                  subtitle={`${seniorSales.length} discounted receipts`}
                  showChevron
                />
              )}
              <ListRow
                onClick={() => setView("accountant")}
                leading={
                  <IconTile tone="blue">
                    <MailCheck className="size-5" />
                  </IconTile>
                }
                title="Send to my accountant"
                subtitle={state.accountantEmail || "Add accountant email"}
                showChevron
              />
            </GroupCard>
          </section>

          <section className="space-y-2">
            <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
              {variant.hub.rightColumnTitle}
            </h2>
            <GroupCard>
              {variant.hub.rightTiles.map((tile) => (
                <ListRow
                  key={tile.id}
                  onClick={() => setView(tile.targetView)}
                  leading={renderTileIcon(tile.iconKey)}
                  title={tile.title}
                  subtitle={tile.subtitle}
                  showChevron
                />
              ))}
            </GroupCard>
          </section>
        </div>
      </div>
    </PageStage>
  );
}
