import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  Coins,
  FileText,
  Receipt,
  Wallet,
} from "lucide-react";

import {
  GroupCard,
  IconTile,
  ListRow,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/money")({
  component: MoneyPage,
});

function MoneyPage() {
  const navigate = useNavigate();
  const { state, loading, formatPhp } = useShopStore();

  if (loading) {
    return <ShopLoadingState label="Loading money totals..." />;
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const moneyInToday = state.sales
    .filter((s) => s.status !== "Refunded" && s.createdAt.slice(0, 10) === todayStr)
    .reduce((sum, s) => sum + s.total, 0);

  const moneyOutToday = state.expenses
    .filter((e) => (e.createdAt ? e.createdAt.slice(0, 10) === todayStr : e.date.includes("Today")))
    .reduce((sum, e) => sum + e.amount, 0);

  const owedToYou = state.customers.reduce((s, c) => s + c.balanceOwed, 0);
  const billsToPay = state.bills
    .filter((b) => b.status !== "Paid")
    .reduce((s, b) => s + b.amount, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="shop-title-fluid font-display font-bold text-foreground">Money</h1>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            to={"/cash-drawer" as never}
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Coins className="size-3.5 text-primary dark:text-blue-400" />
            Cash drawer
          </Link>
          <Link
            to="/cash-flow"
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Wallet className="size-3.5 text-primary dark:text-blue-400" />
            Cash flow
          </Link>
          <Link
            to="/invoices"
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <FileText className="size-3.5 text-primary dark:text-blue-400" />
            Invoices
          </Link>
          <Link
            to="/tax"
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Receipt className="size-3.5 text-primary dark:text-blue-400" />
            Receipts & tax
          </Link>
          <Link
            to="/reports"
            className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3.5 text-xs font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <BarChart3 className="size-3.5 text-primary dark:text-blue-400" />
            Reports
          </Link>
        </div>
      </div>

      {/* Balanced 2-Column Board on Tablet & Desktop / Stacked on Mobile */}
      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        <div className="min-w-0 space-y-4">
          <div className="grid grid-cols-2 items-stretch gap-3 sm:gap-4">
            <GroupCard className="p-4 sm:p-5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <ArrowDownLeft className="size-4 shrink-0" />
                <span>Money in today</span>
              </div>
              <p className="mt-2 break-words font-display text-xl font-extrabold tabular-nums text-foreground sm:text-2xl">
                {formatPhp(moneyInToday)}
              </p>
            </GroupCard>

            <GroupCard className="p-4 sm:p-5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
                <ArrowUpRight className="size-4 shrink-0" />
                <span>Money out today</span>
              </div>
              <p className="mt-2 break-words font-display text-xl font-extrabold tabular-nums text-foreground sm:text-2xl">
                {formatPhp(moneyOutToday)}
              </p>
            </GroupCard>
          </div>

          <GroupCard>
            <ListRow
              onClick={() => navigate({ to: "/receivables" })}
              leading={
                <IconTile tone="blue">
                  <ArrowDownLeft className="size-5" />
                </IconTile>
              }
              title="Owed to you"
              subtitle={`${state.customers.filter((c) => c.balanceOwed > 0).length} customers have balances`}
              trailing={<StatusPill tone="amber">{formatPhp(owedToYou)} · Collect</StatusPill>}
              showChevron
            />
            <ListRow
              onClick={() => navigate({ to: "/payables" })}
              leading={
                <IconTile tone="red">
                  <ArrowUpRight className="size-5" />
                </IconTile>
              }
              title="Bills to pay"
              subtitle={`${state.bills.filter((b) => b.status !== "Paid").length} bills waiting`}
              trailing={<StatusPill tone="red">{formatPhp(billsToPay)} · Pay</StatusPill>}
              showChevron
            />
          </GroupCard>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PrimaryButton variant="white" onClick={() => navigate({ to: "/expenses" })}>
              <Receipt className="size-4 text-amber-700 dark:text-amber-300" />
              Add expense
            </PrimaryButton>
            <PrimaryButton onClick={() => navigate({ to: "/receivables" })}>
              <ArrowDownLeft className="size-4" />
              Get paid
            </PrimaryButton>
          </div>
        </div>

        <div className="min-w-0 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="shop-section-fluid font-display font-bold text-foreground">Latest</h2>
            <Link to="/cash-flow" className="text-sm font-semibold text-primary dark:text-blue-400">
              See all
            </Link>
          </div>
          <GroupCard>
            {state.expenses.length === 0 ? (
              <div className="p-6 text-center">
                <p className="font-display text-base font-bold text-foreground">No expenses yet</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Recorded shop expenses will show up here.
                </p>
              </div>
            ) : (
              state.expenses.slice(0, 5).map((exp) => (
                <ListRow
                  key={exp.id}
                  onClick={() => navigate({ to: "/expenses" })}
                  leading={
                    <IconTile tone="amber">
                      <Receipt className="size-5" />
                    </IconTile>
                  }
                  title={exp.title}
                  subtitle={`${exp.date} · ${exp.paidWith}`}
                  trailing={
                    <span className="font-display text-[15px] font-bold tabular-nums text-destructive">
                      -{formatPhp(exp.amount)}
                    </span>
                  }
                />
              ))
            )}
          </GroupCard>
        </div>
      </div>
    </div>
  );
}
