import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Receipt, X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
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
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/expenses")({
  component: ExpensesPage,
});

const EXPENSE_CATS = ["Supplies", "Packaging", "Rent", "Electricity", "Internet & phone", "Other"];

function ExpensesPage() {
  const { state, loading, createExpense, formatPhp } = useShopStore();
  const [openAdd, setOpenAdd] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Supplies");
  const [amount, setAmount] = useState("");
  const [paidWith, setPaidWith] = useState<"Cash" | "GCash" | "Bank">("Cash");
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Expenses" backTo="/money" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  async function handleAddExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      toast.error("Please enter what you paid for.");
      return;
    }
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter an amount greater than 0.");
      return;
    }
    setBusy(true);
    try {
      await createExpense({
        title: title.trim(),
        category,
        amount: amt,
        paidWith,
      });
      toast.success(`Saved expense ${formatPhp(amt)}`);
      setTitle("");
      setAmount("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save expense.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Expenses"
        subtitle="Money spent to keep your shop running."
        backTo="/money"
        right={<InlineAddButton label="Add expense" onClick={() => setOpenAdd(true)} />}
      />

      {state.expenses.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <p className="font-display text-lg font-bold text-foreground">No expenses logged yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Record daily shop costs like supplies, delivery, or utilities.
          </p>
          <div className="mt-5 flex justify-center">
            <PrimaryButton inline onClick={() => setOpenAdd(true)}>
              Add expense
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <GroupCard>
          {state.expenses.map((exp) => (
            <ListRow
              key={exp.id}
              leading={
                <IconTile tone="amber">
                  <Receipt className="size-5" />
                </IconTile>
              }
              title={exp.title}
              subtitle={`${exp.category} · ${exp.date}`}
              trailing={
                <div className="text-right">
                  <p className="font-display text-[15px] font-bold tabular-nums text-destructive">
                    -{formatPhp(exp.amount)}
                  </p>
                  <StatusPill tone="slate">{exp.paidWith}</StatusPill>
                </div>
              }
            />
          ))}
        </GroupCard>
      )}

      {/* 10 Add expense sheet */}
      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">Add expense</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleAddExpense} className="space-y-4">
              <GroupCard className="space-y-3.5 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    What was it for?
                  </label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Supplies, packaging, delivery"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    How much? (₱)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0"
                    className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 font-display text-xl font-bold tabular-nums text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Group</label>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {EXPENSE_CATS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCategory(c)}
                        className={cn(
                          "rounded-full px-3 py-1.5 text-xs font-semibold",
                          category === c
                            ? "bg-pill-active text-pill-active-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Paid with</label>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    {(["Cash", "GCash", "Bank"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPaidWith(m)}
                        className={cn(
                          "h-10 rounded-xl text-xs font-semibold",
                          paidWith === m
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
              </GroupCard>
              <PrimaryButton type="submit" disabled={busy}>
                Save expense
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
