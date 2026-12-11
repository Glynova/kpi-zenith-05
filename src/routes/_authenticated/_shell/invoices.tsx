import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { FileText, Users, X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  InlineAddButton,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  ShopLogoBadge,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import {
  formatTaxIdEntriesForReceipt,
  resolveReceiptAddressLines,
} from "@/lib/tax/receipt-template";
import { loadBusinessTaxWorkspace } from "@/lib/tax/service";

export const Route = createFileRoute("/_authenticated/_shell/invoices")({
  component: InvoicesPage,
});

function InvoicesPage() {
  const navigate = useNavigate();
  const { state, loading, createInvoice, markInvoicePaid, formatPhp } = useShopStore();
  const [filter, setFilter] = useState<"all" | "Unpaid" | "Late" | "Paid">("all");
  const [openNew, setOpenNew] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [itemTitle, setItemTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: taxWorkspace } = useQuery({
    queryKey: ["tax-workspace", state.businessId],
    enabled: !!state.businessId,
    queryFn: () => loadBusinessTaxWorkspace(state.businessId!),
  });

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Invoices" backTo="/money" />
        <ShopLoadingState label="Loading invoices..." />
      </PageStage>
    );
  }

  const effectiveCustomerId = customerId || state.customers[0]?.id || "";
  const filtered = state.invoices.filter((inv) =>
    filter === "all" ? true : inv.status === filter,
  );

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    const cust = state.customers.find((c) => c.id === effectiveCustomerId);
    if (!cust) {
      toast.error("Please add a customer first.");
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a valid invoice amount.");
      return;
    }
    if (!itemTitle.trim()) {
      toast.error("Enter what this invoice is for.");
      return;
    }
    setBusy(true);
    try {
      await createInvoice({
        customerId: cust.id,
        title: itemTitle.trim(),
        amount: amt,
        dueDate: dueDate || undefined,
      });
      toast.success(`Created invoice for ${cust.name}`);
      setItemTitle("");
      setAmount("");
      setDueDate("");
      setOpenNew(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save invoice.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Invoices"
        subtitle="Send bills to customers and see who still owes you."
        backTo="/money"
        right={<InlineAddButton label="New invoice" onClick={() => setOpenNew(true)} />}
      />

      <GroupCard className="flex items-center gap-3 px-4 py-3">
        <ShopLogoBadge
          logoUrl={state.businessLogoUrl}
          name={state.shopName || "My Shop"}
          size="sm"
        />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-sm font-extrabold text-foreground">
            {state.shopName || "My Shop"}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {(() => {
              const profile = taxWorkspace?.profile;
              if (profile) {
                const addrLines = resolveReceiptAddressLines({
                  useRegisteredAddress: state.useRegisteredAddress,
                  storeAddress: state.customAddress,
                  registeredAddress: profile.registeredAddress || state.address,
                  countryCode: profile.countryCode,
                });
                const taxIds = formatTaxIdEntriesForReceipt(profile).map(
                  (e) => `${e.label} ${e.value}`,
                );
                const parts = [...addrLines, ...taxIds];
                if (parts.length > 0) return parts.join(" · ");
              }
              return (
                [state.address, state.tin ? `TIN ${state.tin}` : null]
                  .filter(Boolean)
                  .join(" · ") || "Issued customer invoices & payment tracking"
              );
            })()}
          </p>
        </div>
      </GroupCard>

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.invoices.length}` },
          { id: "Unpaid", label: "Unpaid" },
          { id: "Late", label: "Late" },
          { id: "Paid", label: "Paid" },
        ]}
      />

      {filtered.length === 0 ? (
        <GroupCard className="space-y-4 p-7 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
            {state.customers.length === 0 ? (
              <Users className="size-7" />
            ) : (
              <FileText className="size-7" />
            )}
          </div>
          <div>
            <p className="font-display text-lg font-bold text-foreground">
              {state.invoices.length === 0
                ? state.customers.length === 0
                  ? "Add a customer first"
                  : "No invoices sent yet"
                : `No ${filter.toLowerCase()} invoices`}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {state.invoices.length === 0
                ? state.customers.length === 0
                  ? "Create a customer record so you can send them itemized invoices and track balances."
                  : "Create your first invoice to track unpaid and collected customer bills."
                : "Try switching filters or create a new invoice."}
            </p>
          </div>
          <div className="flex justify-center gap-2">
            {state.customers.length === 0 ? (
              <PrimaryButton inline onClick={() => navigate({ to: "/customers" })}>
                Go to customers
              </PrimaryButton>
            ) : (
              <PrimaryButton inline onClick={() => setOpenNew(true)}>
                Create first invoice
              </PrimaryButton>
            )}
          </div>
        </GroupCard>
      ) : (
        <GroupCard>
          {filtered.map((inv) => (
            <ListRow
              key={inv.id}
              onClick={async () => {
                if (inv.status !== "Paid") {
                  try {
                    await markInvoicePaid(inv.id);
                    toast.success(`Marked ${inv.invoiceNumber} as paid`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not update invoice.");
                  }
                }
              }}
              leading={
                <IconTile
                  tone={inv.status === "Paid" ? "green" : inv.status === "Late" ? "red" : "amber"}
                >
                  <FileText className="size-5" />
                </IconTile>
              }
              title={inv.customerName}
              subtitle={`${inv.invoiceNumber} · Due ${inv.dueDate}`}
              trailing={
                <div className="text-right">
                  <p className="font-display text-[15px] font-bold tabular-nums">
                    {formatPhp(inv.amount)}
                  </p>
                  <StatusPill
                    tone={inv.status === "Paid" ? "green" : inv.status === "Late" ? "red" : "amber"}
                  >
                    {inv.status}
                  </StatusPill>
                </div>
              }
            />
          ))}
        </GroupCard>
      )}

      {/* 44 New invoice */}
      {openNew && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">New invoice</h2>
              <button
                type="button"
                onClick={() => setOpenNew(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            {state.customers.length === 0 ? (
              <div className="space-y-4 py-4 text-center">
                <p className="text-sm text-muted-foreground">
                  Add a customer before creating an invoice so their balance stays linked.
                </p>
                <PrimaryButton
                  onClick={() => {
                    setOpenNew(false);
                    navigate({ to: "/customers" });
                  }}
                >
                  Add a customer
                </PrimaryButton>
              </div>
            ) : (
              <form onSubmit={handleCreateInvoice} className="space-y-4">
                <GroupCard className="space-y-3 p-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Customer</label>
                    <select
                      value={effectiveCustomerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                    >
                      {state.customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      What is it for?
                    </label>
                    <input
                      value={itemTitle}
                      onChange={(e) => setItemTitle(e.target.value)}
                      placeholder="Order or service details"
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Amount ({state.currency})
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="0.01"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0.00"
                        className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Due date
                      </label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                      />
                    </div>
                  </div>
                </GroupCard>
                <PrimaryButton type="submit" disabled={busy}>
                  {busy ? "Saving..." : "Save & send invoice"}
                </PrimaryButton>
              </form>
            )}
          </div>
        </div>
      )}
    </PageStage>
  );
}
