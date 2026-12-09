import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Receipt, X } from "lucide-react";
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
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/payables")({
  component: BillsToPayPage,
});

function BillsToPayPage() {
  const { state, loading, createBill, payBill, formatPhp } = useShopStore();
  const [filter, setFilter] = useState<"all" | "Due soon" | "Late" | "Paid">("all");
  const [openAdd, setOpenAdd] = useState(false);
  const [supplierName, setSupplierName] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [category, setCategory] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Bills to pay" backTo="/money" />
        <ShopLoadingState label="Loading bills..." />
      </PageStage>
    );
  }

  const filtered = state.bills.filter((b) => (filter === "all" ? true : b.status === filter));
  const totalOpen = state.bills
    .filter((b) => b.status !== "Paid")
    .reduce((s, b) => s + b.amount, 0);

  async function handleAddBill(e: React.FormEvent) {
    e.preventDefault();
    const selectedSup = supplierId ? state.suppliers.find((s) => s.id === supplierId) : undefined;
    const payTo = supplierName.trim() || selectedSup?.name || "";
    if (!payTo) {
      toast.error("Please enter who to pay.");
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Please enter a valid bill amount.");
      return;
    }
    setBusy(true);
    try {
      await createBill({
        supplierId: selectedSup?.id,
        supplierName: payTo,
        category: category.trim() || "Bill",
        amount: amt,
        dueDate: dueDate || "",
      });
      toast.success(`Added bill for ${payTo}`);
      setSupplierName("");
      setSupplierId("");
      setCategory("");
      setAmount("");
      setDueDate("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save bill.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Bills to pay"
        subtitle="Rent, utilities, internet, and supplier bills."
        backTo="/money"
        right={
          <div className="flex items-center gap-2">
            <StatusPill tone="red">{formatPhp(totalOpen)} due</StatusPill>
            <InlineAddButton label="Add a bill" onClick={() => setOpenAdd(true)} />
          </div>
        }
      />

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.bills.length}` },
          { id: "Due soon", label: "Due soon" },
          { id: "Late", label: "Late" },
          { id: "Paid", label: "Paid" },
        ]}
      />

      {filtered.length === 0 ? (
        <GroupCard className="space-y-4 p-7 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
            <Receipt className="size-7" />
          </div>
          <div>
            <p className="font-display text-lg font-bold text-foreground">
              {state.bills.length === 0
                ? "No bills recorded yet"
                : `No ${filter.toLowerCase()} bills`}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {state.bills.length === 0
                ? "Add recurring rent, electricity, internet, or supplier bills so you never miss a due date."
                : "Try another status filter or record a new bill."}
            </p>
          </div>
          <div className="flex justify-center">
            <PrimaryButton inline onClick={() => setOpenAdd(true)}>
              Add your first bill
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <GroupCard>
          {filtered.map((bill) => (
            <ListRow
              key={bill.id}
              onClick={async () => {
                if (bill.status !== "Paid") {
                  try {
                    await payBill(bill.id);
                    toast.success(`Paid ${bill.supplierName}`);
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not mark bill paid.");
                  }
                }
              }}
              leading={
                <IconTile
                  tone={bill.status === "Paid" ? "green" : bill.status === "Late" ? "red" : "amber"}
                >
                  <Receipt className="size-5" />
                </IconTile>
              }
              title={bill.supplierName}
              subtitle={`${bill.category} · ${bill.dueDate}`}
              trailing={
                <div className="text-right">
                  <p className="font-display text-[15px] font-bold tabular-nums">
                    {formatPhp(bill.amount)}
                  </p>
                  <StatusPill
                    tone={
                      bill.status === "Paid" ? "green" : bill.status === "Late" ? "red" : "amber"
                    }
                  >
                    {bill.status === "Paid" ? "Paid" : `${bill.status} · Pay`}
                  </StatusPill>
                </div>
              }
            />
          ))}
        </GroupCard>
      )}

      {/* L9 Add a bill */}
      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-3 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">Add a bill</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleAddBill} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                {state.suppliers.length > 0 && (
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Saved supplier (optional)
                    </label>
                    <select
                      value={supplierId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setSupplierId(id);
                        const match = state.suppliers.find((s) => s.id === id);
                        if (match) setSupplierName(match.name);
                      }}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                    >
                      <option value="">Other payee / utility</option>
                      {state.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Who to pay</label>
                  <input
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    placeholder="Supplier or utility provider name"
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
                    <label className="text-xs font-semibold text-muted-foreground">Due date</label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Type</label>
                  <input
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Rent, electricity, internet, or stock"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
              </GroupCard>
              <PrimaryButton type="submit" disabled={busy}>
                {busy ? "Saving..." : "Save bill"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
