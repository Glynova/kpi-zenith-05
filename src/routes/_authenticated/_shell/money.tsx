import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, ArrowLeft, ArrowUpRight } from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerSurface } from "@/components/financial-ui";
import { CashProjectionPanel, RecurringBillsPanel } from "@/components/money-cash-projection";
import { FinanceCardDialog, MetallicCardDeck } from "@/components/money-metallic-cards";
import { PageStage } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import {
  buildCashProjection,
  classifyPaymentChannel,
  DEFAULT_FINANCE_CARDS,
  deriveCardBalances,
  normalizeFinanceSettings,
  readLocalFinanceSettings,
  writeLocalFinanceSettings,
  type FinanceCard,
  type FinanceTrackerSettings,
  type RecurringCashItem,
} from "@/lib/money-projection";
import {
  buildLatestMoneyMovements,
  computeCashFlowTotals,
  computeMoneySummary,
  formatMoneyDecimal,
  type MoneyMovementItem,
} from "@/lib/money-summary";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/money")({
  validateSearch: (search: Record<string, unknown>): { view?: "ledger" } =>
    search.view === "ledger" ? { view: "ledger" } : {},
  component: MoneyPage,
});

function MoneyLoadingSkeleton() {
  return (
    <PageStage size="wide">
      <div className="space-y-5">
        <Skeleton className="h-9 w-28 rounded-lg" />
        <div className="flex flex-nowrap items-center gap-2 overflow-hidden">
          <Skeleton className="h-9 w-28 shrink-0 rounded-full" />
          <Skeleton className="h-9 w-22 shrink-0 rounded-full" />
          <Skeleton className="h-9 w-32 shrink-0 rounded-full" />
          <Skeleton className="h-9 w-22 shrink-0 rounded-full" />
        </div>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-12 md:gap-6">
          <div className="space-y-4 md:col-span-7">
            <div className="grid grid-cols-2 gap-3.5 sm:gap-4">
              <Skeleton className="h-32 rounded-2xl" />
              <Skeleton className="h-32 rounded-2xl" />
            </div>
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
            <div className="grid grid-cols-2 gap-3.5">
              <Skeleton className="h-12 rounded-xl" />
              <Skeleton className="h-12 rounded-xl" />
            </div>
          </div>
          <div className="space-y-3 md:col-span-5">
            <div className="flex items-center justify-between">
              <Skeleton className="h-6 w-20 rounded-md" />
              <Skeleton className="h-5 w-24 rounded-md" />
            </div>
            <Skeleton className="h-64 rounded-2xl" />
          </div>
        </div>
      </div>
    </PageStage>
  );
}

function MoneyPage() {
  const navigate = useNavigate();
  const { view } = Route.useSearch();
  const { state, loading, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [selected, setSelected] = useState<MoneyMovementItem | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(() => view === "ledger");
  const [returnToLedger, setReturnToLedger] = useState(false);
  const [ledgerFilter, setLedgerFilter] = useState<"all" | "in" | "out">("all");
  const [selectedCardId, setSelectedCardId] = useState<string>("all");
  const [horizonDays, setHorizonDays] = useState<30 | 60 | 90>(30);
  const [cardDialogOpen, setCardDialogOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<FinanceCard | null>(null);
  const [financeSettings, setFinanceSettings] = useState<FinanceTrackerSettings>({
    cards: DEFAULT_FINANCE_CARDS,
    recurring: [],
  });

  useEffect(() => {
    if (!state.businessId) return;
    const local = readLocalFinanceSettings(state.businessId);
    if (local) {
      setFinanceSettings(local);
    }
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase
          .from("business_settings")
          .select("extra")
          .eq("business_id", state.businessId)
          .maybeSingle();
        if (cancelled) return;
        const extraObj =
          data && "extra" in data && data.extra && typeof data.extra === "object"
            ? (data.extra as Record<string, unknown>)
            : null;
        const remote = extraObj?.finance_tracker;
        if (remote) {
          const normalized = normalizeFinanceSettings(remote);
          setFinanceSettings(normalized);
          writeLocalFinanceSettings(state.businessId, normalized);
        }
      } catch {
        // Keep local/default settings if remote read fails
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [state.businessId]);

  function persistFinanceSettings(next: FinanceTrackerSettings) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setFinanceSettings(next);
    if (!state.businessId) return;
    writeLocalFinanceSettings(state.businessId, next);
    (async () => {
      try {
        const { data } = await supabase
          .from("business_settings")
          .select("extra")
          .eq("business_id", state.businessId)
          .maybeSingle();
        const existingExtra =
          data && "extra" in data && data.extra && typeof data.extra === "object"
            ? (data.extra as Record<string, unknown>)
            : {};
        const mergedExtra = {
          ...existingExtra,
          finance_tracker: next,
        };
        await supabase
          .from("business_settings")
          .update({ extra: mergedExtra } as never)
          .eq("business_id", state.businessId);
      } catch {
        // Local copy already saved
      }
    })();
  }

  function handleSaveCard(card: FinanceCard) {
    const exists = financeSettings.cards.some((c) => c.id === card.id);
    const nextCards = exists
      ? financeSettings.cards.map((c) => (c.id === card.id ? card : c))
      : [...financeSettings.cards, card];
    persistFinanceSettings({ ...financeSettings, cards: nextCards });
    toast.success(exists ? `Updated ${card.name}` : `Added ${card.name}`);
  }

  function handleDeleteCard(cardId: string) {
    const nextCards = financeSettings.cards.filter((c) => c.id !== cardId);
    persistFinanceSettings({ ...financeSettings, cards: nextCards });
    if (selectedCardId === cardId) setSelectedCardId("all");
    toast.success("Card removed");
  }

  function handleSaveRecurring(item: RecurringCashItem) {
    const exists = financeSettings.recurring.some((r) => r.id === item.id);
    const nextRecurring = exists
      ? financeSettings.recurring.map((r) => (r.id === item.id ? item : r))
      : [...financeSettings.recurring, item];
    persistFinanceSettings({ ...financeSettings, recurring: nextRecurring });
    toast.success(exists ? `Updated ${item.title}` : `Added ${item.title}`);
  }

  function handleToggleRecurring(id: string, active: boolean) {
    const nextRecurring = financeSettings.recurring.map((r) =>
      r.id === id ? { ...r, active } : r,
    );
    persistFinanceSettings({ ...financeSettings, recurring: nextRecurring });
  }

  function handleDeleteRecurring(id: string) {
    const nextRecurring = financeSettings.recurring.filter((r) => r.id !== id);
    persistFinanceSettings({ ...financeSettings, recurring: nextRecurring });
    toast.success("Recurring item removed");
  }

  useEffect(() => {
    if (view === "ledger") {
      setLedgerOpen(true);
    }
  }, [view]);

  function openLedger() {
    setLedgerOpen(true);
    if (view !== "ledger") {
      navigate({ to: "/money", search: { view: "ledger" }, replace: true });
    }
  }

  function closeLedger() {
    setLedgerOpen(false);
    if (view === "ledger") {
      navigate({ to: "/money", search: {}, replace: true });
    }
  }

  const metrics = useMemo(
    () =>
      computeMoneySummary({
        sales: state.sales,
        expenses: state.expenses,
        bills: state.bills,
        customers: state.customers,
      }),
    [state.sales, state.expenses, state.bills, state.customers],
  );

  const cashFlowTotals = useMemo(
    () =>
      computeCashFlowTotals({
        sales: state.sales,
        expenses: state.expenses,
        bills: state.bills,
      }),
    [state.sales, state.expenses, state.bills],
  );

  const cardSummaries = useMemo(
    () =>
      deriveCardBalances({
        cards: financeSettings.cards,
        sales: state.sales,
        expenses: state.expenses,
        bills: state.bills,
      }),
    [financeSettings.cards, state.sales, state.expenses, state.bills],
  );

  const activeCard =
    selectedCardId === "all" ? null : (cardSummaries.find((c) => c.id === selectedCardId) ?? null);

  const cashProjection = useMemo(
    () =>
      buildCashProjection({
        cardSummaries,
        selectedCardId,
        sales: state.sales,
        expenses: state.expenses,
        bills: state.bills,
        customers: state.customers,
        recurring: financeSettings.recurring,
        horizonDays,
      }),
    [
      cardSummaries,
      selectedCardId,
      state.sales,
      state.expenses,
      state.bills,
      state.customers,
      financeSettings.recurring,
      horizonDays,
    ],
  );

  const movements = useMemo(() => {
    const base = buildLatestMoneyMovements({
      sales: state.sales,
      expenses: state.expenses,
      bills: state.bills,
      limit: activeCard ? 60 : 5,
    });
    if (!activeCard) return base;
    if (!activeCard.linkedChannel) return [];
    return base
      .filter((m) => {
        if (m.kind === "sale")
          return classifyPaymentChannel(m.sale.method) === activeCard.linkedChannel;
        if (m.kind === "expense")
          return (
            (classifyPaymentChannel(m.expense.paidWith) ?? "cash") === activeCard.linkedChannel
          );
        return (
          (classifyPaymentChannel(m.bill.paymentMethod) ?? "cash") === activeCard.linkedChannel
        );
      })
      .slice(0, 5);
  }, [state.sales, state.expenses, state.bills, activeCard]);

  const fullLedgerMovements = useMemo(() => {
    const all = buildLatestMoneyMovements({
      sales: state.sales,
      expenses: state.expenses,
      bills: state.bills,
      limit: 100,
    });
    if (ledgerFilter === "in") return all.filter((m) => m.inflow);
    if (ledgerFilter === "out") return all.filter((m) => !m.inflow);
    return all;
  }, [state.sales, state.expenses, state.bills, ledgerFilter]);

  if (loading) {
    return <MoneyLoadingSkeleton />;
  }

  const currencySymbol = state.currency || "₱";
  const owedSubtitle =
    metrics.owingCustomerCount === 0 ? "All settled" : `${metrics.owingCustomerCount} unpaid`;

  const billsSubtitle =
    metrics.unpaidBillCount === 0
      ? "None due"
      : metrics.dueSoonOrLateBillCount > 0
        ? `${metrics.dueSoonOrLateBillCount} due soon`
        : `${metrics.unpaidBillCount} unpaid`;

  return (
    <PageStage size="wide">
      <div className="space-y-4 sm:space-y-5">
        <h1 className="font-display text-[30px] font-extrabold leading-tight tracking-tight text-foreground sm:text-[32px]">
          Money
        </h1>

        <nav
          aria-label="Money tools"
          className="no-scrollbar flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5"
        >
          <Link
            to="/daily-close"
            search={{ tab: "cash" }}
            className="inline-flex min-h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground shadow-[var(--shadow-card)] transition duration-150 hover:border-primary/40 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]"
          >
            Cash drawer
          </Link>
          <Link
            to="/invoices"
            className="inline-flex min-h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground shadow-[var(--shadow-card)] transition duration-150 hover:border-primary/40 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]"
          >
            Invoices
          </Link>
          <Link
            to="/tax"
            className="inline-flex min-h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground shadow-[var(--shadow-card)] transition duration-150 hover:border-primary/40 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]"
          >
            Receipts &amp; tax
          </Link>
          <Link
            to="/reports"
            className="inline-flex min-h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-bold text-foreground shadow-[var(--shadow-card)] transition duration-150 hover:border-primary/40 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]"
          >
            Reports
          </Link>
        </nav>

        <MetallicCardDeck
          cards={cardSummaries}
          selectedCardId={selectedCardId}
          onSelectCard={setSelectedCardId}
          onEditCard={(card) => {
            setEditingCard(card);
            setCardDialogOpen(true);
          }}
          onAddCard={() => {
            setEditingCard(null);
            setCardDialogOpen(true);
          }}
          formatMoney={formatPhp}
          readOnly={isReadOnly}
        />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 lg:col-span-8">
            <CashProjectionPanel
              projection={cashProjection}
              horizonDays={horizonDays}
              onChangeHorizon={setHorizonDays}
              scopeLabel={activeCard ? activeCard.name : "All accounts"}
              formatMoney={formatPhp}
            />
          </div>
          <div className="min-w-0 lg:col-span-4">
            <RecurringBillsPanel
              items={financeSettings.recurring}
              cards={financeSettings.cards}
              onSave={handleSaveRecurring}
              onToggle={handleToggleRecurring}
              onDelete={handleDeleteRecurring}
              formatMoney={formatPhp}
              readOnly={isReadOnly}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-12 md:items-start md:gap-6">
          {/* Left column: Daily cash KPIs, open balances, primary actions */}
          <div className="min-w-0 space-y-4 md:col-span-7">
            <div className="grid grid-cols-2 gap-3.5 sm:gap-4">
              <button
                type="button"
                onClick={() => navigate({ to: "/sales" })}
                className="group flex min-w-0 flex-col items-start rounded-2xl bg-card p-4 text-left shadow-[var(--shadow-card)] ring-1 ring-border/70 transition duration-150 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.99] sm:p-5"
              >
                <span className="grid size-10 place-items-center rounded-xl bg-success/12 text-success dark:bg-success/18 sm:size-11">
                  <ArrowDownLeft className="size-5 stroke-[2.2]" />
                </span>
                <span className="mt-3.5 block w-full truncate text-[13px] font-medium text-muted-foreground">
                  Money in today
                </span>
                <span className="mt-0.5 block w-full truncate font-display text-[22px] font-extrabold tracking-tight tabular-nums text-foreground sm:text-[26px]">
                  {formatPhp(metrics.moneyInToday)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => navigate({ to: "/expenses" })}
                className="group flex min-w-0 flex-col items-start rounded-2xl bg-card p-4 text-left shadow-[var(--shadow-card)] ring-1 ring-border/70 transition duration-150 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.99] sm:p-5"
              >
                <span className="grid size-10 place-items-center rounded-xl bg-destructive/12 text-destructive dark:bg-destructive/18 sm:size-11">
                  <ArrowUpRight className="size-5 stroke-[2.2]" />
                </span>
                <span className="mt-3.5 block w-full truncate text-[13px] font-medium text-muted-foreground">
                  Money out today
                </span>
                <span className="mt-0.5 block w-full truncate font-display text-[22px] font-extrabold tracking-tight tabular-nums text-foreground sm:text-[26px]">
                  {formatPhp(metrics.moneyOutToday)}
                </span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-2xl bg-card p-4 shadow-[var(--shadow-card)] ring-1 ring-border/70 sm:p-5">
              <dl className="min-w-0 flex-1">
                <dt className="text-[13px] font-medium text-muted-foreground">Owed to you</dt>
                <dd className="mt-0.5 truncate font-display text-[26px] font-extrabold tracking-tight tabular-nums text-foreground sm:text-[28px]">
                  {formatPhp(metrics.owedToYou)}
                </dd>
                <dd className="mt-1 truncate text-[13px] text-muted-foreground">{owedSubtitle}</dd>
              </dl>
              <button
                type="button"
                onClick={() => navigate({ to: "/receivables" })}
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl bg-secondary px-5 text-sm font-bold text-primary whitespace-nowrap transition duration-150 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98] dark:bg-primary/18 dark:text-blue-300 dark:hover:bg-primary/26"
              >
                Collect
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-2xl bg-card p-4 shadow-[var(--shadow-card)] ring-1 ring-border/70 sm:p-5">
              <dl className="min-w-0 flex-1">
                <dt className="text-[13px] font-medium text-muted-foreground">You owe suppliers</dt>
                <dd className="mt-0.5 truncate font-display text-[26px] font-extrabold tracking-tight tabular-nums text-foreground sm:text-[28px]">
                  {formatPhp(metrics.youOweSuppliers)}
                </dd>
                <dd className="mt-1 truncate text-[13px] text-muted-foreground">{billsSubtitle}</dd>
              </dl>
              <button
                type="button"
                onClick={() => navigate({ to: "/payables" })}
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card px-6 text-sm font-bold text-foreground whitespace-nowrap transition duration-150 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]"
              >
                Pay
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3.5 pt-0.5">
              <button
                type="button"
                onClick={() => navigate({ to: "/expenses" })}
                className="inline-flex h-12 items-center justify-center rounded-xl bg-primary px-4 text-[15px] font-bold text-primary-foreground shadow-[var(--shadow-fab)] whitespace-nowrap transition duration-150 hover:bg-primary/92 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 active:scale-[0.99]"
              >
                Add expense
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate({
                    to: metrics.owingCustomerCount > 0 ? "/receivables" : "/invoices",
                  })
                }
                className="inline-flex h-12 items-center justify-center rounded-xl border border-border bg-card px-4 text-[15px] font-bold text-foreground shadow-[var(--shadow-card)] whitespace-nowrap transition duration-150 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 active:scale-[0.99]"
              >
                Get paid
              </button>
            </div>
          </div>

          {/* Right column: Combined chronological Latest feed & quick links */}
          <div className="min-w-0 space-y-3 md:col-span-5">
            <div className="flex items-center justify-between gap-3 pt-1 md:pt-0">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-foreground">
                {activeCard ? `Latest · ${activeCard.name}` : "Latest"}
              </h2>
              <button
                type="button"
                onClick={openLedger}
                className="shrink-0 cursor-pointer whitespace-nowrap text-sm font-bold text-primary transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                See cash flow
              </button>
            </div>

            <div className="overflow-hidden rounded-2xl bg-card shadow-[var(--shadow-card)] ring-1 ring-border/70 divide-y divide-border/80">
              {movements.length === 0 ? (
                <div className="flex flex-col items-center p-6 text-center">
                  <span className="text-sm font-bold text-foreground">No money activity yet</span>
                </div>
              ) : (
                movements.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSelected(item)}
                    className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors duration-150 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-bold text-foreground">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] font-medium text-muted-foreground">
                        {item.subtitle}
                      </span>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 text-[15px] font-extrabold tabular-nums",
                        item.inflow ? "text-emerald-700 dark:text-emerald-400" : "text-destructive",
                      )}
                    >
                      {item.inflow ? "+" : "-"}
                      {formatMoneyDecimal(item.amount, currencySymbol)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <FinanceCardDialog
        open={cardDialogOpen}
        onOpenChange={setCardDialogOpen}
        initialCard={editingCard}
        onSave={handleSaveCard}
        onDelete={handleDeleteCard}
        formatMoney={formatPhp}
      />

      <Sheet
        open={ledgerOpen}
        onOpenChange={(open) => {
          if (!open) closeLedger();
        }}
      >
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
          <div className="space-y-5">
            <SheetHeader className="text-left">
              <SheetTitle className="font-display text-xl font-bold">Cash flow</SheetTitle>
            </SheetHeader>

            <div className="grid grid-cols-3 gap-2.5">
              <dl className="rounded-xl border border-border bg-card p-3">
                <dt className="text-[11px] font-medium text-muted-foreground">Money in</dt>
                <dd className="mt-1 font-display text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatPhp(cashFlowTotals.totalIn)}
                </dd>
              </dl>
              <dl className="rounded-xl border border-border bg-card p-3">
                <dt className="text-[11px] font-medium text-muted-foreground">Money out</dt>
                <dd className="mt-1 font-display text-base font-bold tabular-nums text-destructive">
                  {formatPhp(cashFlowTotals.totalOut)}
                </dd>
              </dl>
              <dl className="rounded-xl border border-border bg-card p-3">
                <dt className="text-[11px] font-medium text-muted-foreground">Net balance</dt>
                <dd
                  className={cn(
                    "mt-1 font-display text-base font-bold tabular-nums",
                    cashFlowTotals.netBalance >= 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-destructive",
                  )}
                >
                  {formatPhp(cashFlowTotals.netBalance)}
                </dd>
              </dl>
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/45 p-1">
              {[
                { id: "all" as const, label: "All activity" },
                { id: "in" as const, label: "Money in" },
                { id: "out" as const, label: "Money out" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLedgerFilter(opt.id)}
                  className={cn(
                    "h-9 flex-1 cursor-pointer rounded-lg text-xs font-semibold transition",
                    ledgerFilter === opt.id
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="overflow-hidden rounded-2xl border border-border bg-card divide-y divide-border/80">
              {fullLedgerMovements.length === 0 ? (
                <div className="flex flex-col items-center p-8 text-center">
                  <span className="text-sm font-bold text-foreground">No cash movements yet</span>
                </div>
              ) : (
                fullLedgerMovements.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setReturnToLedger(true);
                      setLedgerOpen(false);
                      setSelected(item);
                    }}
                    className="flex min-h-[60px] w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-muted/40"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-foreground">
                        {item.title}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {item.subtitle}
                      </span>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 text-sm font-extrabold tabular-nums",
                        item.inflow ? "text-emerald-700 dark:text-emerald-400" : "text-destructive",
                      )}
                    >
                      {item.inflow ? "+" : "-"}
                      {formatMoneyDecimal(item.amount, currencySymbol)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <Sheet
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null);
            if (returnToLedger) {
              setReturnToLedger(false);
              setLedgerOpen(true);
            }
          }
        }}
      >
        <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
          {returnToLedger && selected && (
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setReturnToLedger(false);
                setLedgerOpen(true);
              }}
              className="mb-3 inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
            >
              <ArrowLeft className="size-3.5" />
              Back to cash flow
            </button>
          )}
          {selected?.kind === "sale" && (
            <div className="space-y-5">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <InlineStatus tone={selected.sale.status === "Pay later" ? "warning" : "nominal"}>
                    {selected.sale.status}
                  </InlineStatus>
                  <span className="text-xs text-muted-foreground">· {selected.sale.method}</span>
                </div>
                <SheetTitle className="font-display text-xl font-bold">
                  Sale {selected.sale.receiptNo}
                </SheetTitle>
                <SheetDescription>
                  {selected.sale.customerName} · {selected.sale.timeLabel}
                </SheetDescription>
              </SheetHeader>

              <LedgerSurface className="p-4">
                <dl>
                  <dt className="text-xs font-medium text-muted-foreground">Total received</dt>
                  <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    +{formatMoneyDecimal(selected.sale.total, currencySymbol)}
                  </dd>
                </dl>
                {selected.sale.cashierName && (
                  <span className="mt-2 block text-xs text-muted-foreground">
                    Cashier: {selected.sale.cashierName}
                  </span>
                )}
              </LedgerSurface>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Items ({selected.sale.items.length})
                </h3>
                <LedgerSurface divided>
                  {selected.sale.items.length === 0 ? (
                    <div className="p-4 text-sm text-muted-foreground">No line items recorded.</div>
                  ) : (
                    selected.sale.items.map((line, idx) => (
                      <div
                        key={`${line.name}-${idx}`}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-medium text-foreground">
                            {line.name}
                          </span>
                          <span className="block text-xs text-muted-foreground tabular-nums">
                            {line.qty} × {formatMoneyDecimal(line.price, currencySymbol)}
                          </span>
                        </div>
                        <span className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                          {formatMoneyDecimal(line.qty * line.price, currencySymbol)}
                        </span>
                      </div>
                    ))
                  )}
                </LedgerSurface>
              </div>

              <Button
                type="button"
                onClick={() => {
                  setSelected(null);
                  navigate({ to: "/sales" });
                }}
                className="w-full rounded-xl"
              >
                Open Sales history
              </Button>
            </div>
          )}

          {selected?.kind === "expense" && (
            <div className="space-y-5">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <InlineStatus tone="warning">{selected.expense.category}</InlineStatus>
                  <span className="text-xs text-muted-foreground">
                    · {selected.expense.paidWith}
                  </span>
                </div>
                <SheetTitle className="font-display text-xl font-bold">
                  {selected.expense.title}
                </SheetTitle>
                <SheetDescription>{selected.expense.date}</SheetDescription>
              </SheetHeader>

              <LedgerSurface className="p-4">
                <dl>
                  <dt className="text-xs font-medium text-muted-foreground">Amount spent</dt>
                  <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-destructive">
                    -{formatMoneyDecimal(selected.expense.amount, currencySymbol)}
                  </dd>
                </dl>
              </LedgerSurface>

              <LedgerSurface divided>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Category</span>
                  <span className="font-medium text-foreground">{selected.expense.category}</span>
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Paid with</span>
                  <span className="font-medium text-foreground">{selected.expense.paidWith}</span>
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Date</span>
                  <span className="font-medium text-foreground">{selected.expense.date}</span>
                </div>
                {selected.expense.note && (
                  <dl className="px-4 py-3">
                    <dt className="text-xs font-medium text-muted-foreground">Note</dt>
                    <dd className="mt-1 text-sm text-foreground">{selected.expense.note}</dd>
                  </dl>
                )}
              </LedgerSurface>

              <Button
                type="button"
                onClick={() => {
                  setSelected(null);
                  navigate({ to: "/expenses" });
                }}
                className="w-full rounded-xl"
              >
                Open Expenses
              </Button>
            </div>
          )}

          {selected?.kind === "bill" && (
            <div className="space-y-5">
              <SheetHeader className="text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <InlineStatus tone="nominal">Paid</InlineStatus>
                  <span className="text-xs text-muted-foreground">
                    · {selected.bill.paymentMethod || "Supplier payment"}
                  </span>
                </div>
                <SheetTitle className="font-display text-xl font-bold">
                  {selected.bill.supplierName}
                </SheetTitle>
                <SheetDescription>{selected.bill.category}</SheetDescription>
              </SheetHeader>

              <LedgerSurface className="p-4">
                <dl>
                  <dt className="text-xs font-medium text-muted-foreground">Amount paid</dt>
                  <dd className="mt-1 font-display text-2xl font-bold tabular-nums text-destructive">
                    -{formatMoneyDecimal(selected.amount, currencySymbol)}
                  </dd>
                </dl>
              </LedgerSurface>

              <LedgerSurface divided>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Supplier</span>
                  <span className="font-medium text-foreground">{selected.bill.supplierName}</span>
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Category</span>
                  <span className="font-medium text-foreground">{selected.bill.category}</span>
                </div>
                <div className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="text-muted-foreground">Payment method</span>
                  <span className="font-medium text-foreground">
                    {selected.bill.paymentMethod || "Cash"}
                  </span>
                </div>
              </LedgerSurface>

              <Button
                type="button"
                onClick={() => {
                  setSelected(null);
                  navigate({ to: "/payables" });
                }}
                className="w-full rounded-xl"
              >
                Open Bills to pay
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </PageStage>
  );
}
