import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDownLeft, CheckCircle2, FileText, Users, X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore, type ShopCustomer } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/receivables")({
  component: ReceivablesPage,
});

function ReceivablesPage() {
  const { state, loading, collectCustomerBalance, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [query, setQuery] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<ShopCustomer | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const owingCustomers = useMemo(
    () =>
      state.customers
        .filter((c) => c.balanceOwed > 0)
        .sort((a, b) => b.balanceOwed - a.balanceOwed),
    [state.customers],
  );

  const summary = useMemo(() => {
    let total = 0;
    let overdue = 0;
    let current = 0;
    for (const c of owingCustomers) {
      total += c.balanceOwed;
      if (c.daysOverdue > 0) overdue += c.balanceOwed;
      else current += c.balanceOwed;
    }
    return { total, overdue, current };
  }, [owingCustomers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return owingCustomers;
    return owingCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q),
    );
  }, [owingCustomers, query]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Owed to you" backTo="/money" />
        <ShopLoadingState label="Loading receivables..." />
      </PageStage>
    );
  }

  function openCollect(customer: ShopCustomer) {
    setSelectedCustomer(customer);
    setPaymentAmount(String(customer.balanceOwed));
  }

  async function handleCollect(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomer) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const amt = Number(paymentAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid payment amount.");
      return;
    }
    setSaving(true);
    try {
      await collectCustomerBalance(selectedCustomer.id, amt);
      toast.success(`Recorded ${formatPhp(amt)} from ${selectedCustomer.name}`);
      setSelectedCustomer(null);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not record payment."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Owed to you"
        backTo="/money"
        right={
          <Link
            to="/invoices"
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-xs font-bold text-foreground transition hover:bg-muted"
          >
            <FileText className="size-4 text-primary" />
            Invoices
          </Link>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="record customer payments" />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <GroupCard className="p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Total receivable
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-foreground">
            {formatPhp(summary.total)}
          </p>
        </GroupCard>
        <GroupCard className="p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Overdue
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-amber-600 dark:text-amber-400">
            {formatPhp(summary.overdue)}
          </p>
        </GroupCard>
        <GroupCard className="col-span-2 p-3.5 sm:col-span-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            Customers owing
          </p>
          <p className="mt-1 font-display text-xl font-extrabold tabular-nums text-foreground">
            {owingCustomers.length}
          </p>
        </GroupCard>
      </div>

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search customer by name, phone, or email"
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="space-y-3 p-8 text-center">
            <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-success/10 text-success">
              {owingCustomers.length === 0 ? (
                <CheckCircle2 className="size-6" />
              ) : (
                <Users className="size-6" />
              )}
            </div>
            <h2 className="font-display text-base font-bold text-foreground">
              {owingCustomers.length === 0
                ? "All customer balances are settled"
                : "No matching customers"}
            </h2>
          </div>
        ) : (
          filtered.map((customer) => (
            <ListRow
              key={customer.id}
              onClick={() => openCollect(customer)}
              leading={
                <IconTile tone={customer.daysOverdue > 0 ? "amber" : "blue"}>
                  <ArrowDownLeft className="size-5" />
                </IconTile>
              }
              title={customer.name}
              subtitle={`${customer.phone || customer.email || "Customer"} · ${
                customer.daysOverdue > 0
                  ? `${customer.daysOverdue} day(s) overdue`
                  : `Last visit: ${customer.lastVisit}`
              }`}
              trailing={
                <div className="flex flex-col items-end gap-1">
                  <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                    {formatPhp(customer.balanceOwed)}
                  </span>
                  <StatusPill tone={customer.daysOverdue > 0 ? "amber" : "blue"}>
                    Collect
                  </StatusPill>
                </div>
              }
              showChevron
            />
          ))
        )}
      </GroupCard>

      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-xl font-bold text-foreground">
                  Collect from {selectedCustomer.name}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Current balance: {formatPhp(selectedCustomer.balanceOwed)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleCollect} className="space-y-4">
              <div className="rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <label className="text-xs font-semibold text-muted-foreground">
                  Amount received ({state.currency || "₱"})
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-lg font-extrabold tabular-nums text-foreground"
                />
              </div>
              <PrimaryButton type="submit" disabled={isReadOnly || saving}>
                {saving ? "Recording..." : "Record payment"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
