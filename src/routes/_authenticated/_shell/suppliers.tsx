import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Phone, RotateCcw, Truck, Users, Wallet, X } from "lucide-react";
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
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore, type ShopSupplier } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/suppliers")({
  component: SuppliersPage,
});

type SupplierFilter = "all" | "owes" | "paid";

function getSupplierInitials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.replace(/[^a-zA-Z0-9]/g, "")[0] ?? "")
    .join("")
    .toUpperCase();
  return letters || "SU";
}

function formatLastOrderText(lastOrder: string): string {
  const clean = lastOrder.trim();
  if (!clean || clean.toLowerCase() === "no orders yet") {
    return "No orders yet";
  }
  return `Last order ${clean}`;
}

function formatSupplierSubtitle(sup: ShopSupplier): string {
  const parts = [sup.contact?.trim(), sup.phone?.trim(), formatLastOrderText(sup.lastOrder)].filter(
    Boolean,
  );
  return parts.join(" · ");
}

function formatDetailSubtitle(sup: ShopSupplier): string {
  const parts = [sup.contact?.trim(), sup.phone?.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "No contact details saved yet";
}

function SuppliersPage() {
  const navigate = useNavigate();
  const { state, loading, createSupplier, formatPhp } = useShopStore();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<SupplierFilter>("all");
  const [selected, setSelected] = useState<ShopSupplier | null>(null);
  const [openAdd, setOpenAdd] = useState(false);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  const summary = useMemo(() => {
    let owesCount = 0;
    let paidCount = 0;
    let totalOwed = 0;
    for (const sup of state.suppliers) {
      if (sup.balanceOwed > 0) {
        owesCount += 1;
        totalOwed += sup.balanceOwed;
      } else {
        paidCount += 1;
      }
    }
    return { owesCount, paidCount, totalOwed };
  }, [state.suppliers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.suppliers.filter((sup) => {
      if (filter === "owes" && sup.balanceOwed <= 0) return false;
      if (filter === "paid" && sup.balanceOwed > 0) return false;
      if (!q) return true;
      return (
        sup.name.toLowerCase().includes(q) ||
        sup.contact.toLowerCase().includes(q) ||
        sup.phone.toLowerCase().includes(q)
      );
    });
  }, [filter, search, state.suppliers]);

  if (loading) {
    return <ShopLoadingState label="Loading suppliers..." />;
  }

  async function addSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Please enter a supplier name.");
      return;
    }
    setSaving(true);
    try {
      await createSupplier({
        name: name.trim(),
        contact: contact.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      toast.success(`Added ${name.trim()}`);
      setName("");
      setContact("");
      setPhone("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save supplier.");
    } finally {
      setSaving(false);
    }
  }

  if (selected) {
    const live = state.suppliers.find((s) => s.id === selected.id) ?? selected;
    const phoneTrimmed = live.phone.trim();
    const hasPhone = Boolean(phoneTrimmed);

    return (
      <PageStage size="balanced">
        <BackHeader
          title={live.name}
          subtitle={formatDetailSubtitle(live)}
          onBack={() => setSelected(null)}
          right={
            live.balanceOwed > 0 ? (
              <StatusPill tone="amber" className="tabular-nums">
                You owe {formatPhp(live.balanceOwed)}
              </StatusPill>
            ) : (
              <StatusPill tone="green">Paid up</StatusPill>
            )
          }
        />

        <div className="grid grid-cols-2 gap-3">
          {hasPhone ? (
            <a
              href={`tel:${phoneTrimmed}`}
              className="flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-card px-4 text-sm font-bold text-foreground shadow-xs ring-1 ring-border transition hover:bg-muted/60"
            >
              <Phone className="size-4 shrink-0 text-primary dark:text-blue-400" />
              <span>Call supplier</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              title="No phone number saved"
              className="flex h-12 cursor-not-allowed items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-card px-4 text-sm font-bold text-muted-foreground opacity-55 ring-1 ring-border"
            >
              <Phone className="size-4 shrink-0" />
              <span>No phone saved</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate({ to: "/purchase-orders" })}
            className="flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm transition hover:bg-primary/90"
          >
            <Truck className="size-4 shrink-0" />
            <span>New order</span>
          </button>
        </div>

        <GroupCard>
          <ListRow
            title="Contact person"
            subtitle="Primary representative"
            trailing={
              <span
                className={cn(
                  "text-sm font-bold",
                  live.contact.trim() ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {live.contact.trim() || "Not added"}
              </span>
            }
          />
          <ListRow
            title="Phone number"
            subtitle="Mobile or landline"
            trailing={
              <span
                className={cn(
                  "text-sm font-bold tabular-nums",
                  hasPhone ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {phoneTrimmed || "Not added"}
              </span>
            }
          />
          <ListRow
            title="Last order"
            subtitle="Most recent purchase order"
            trailing={
              <span className="text-sm font-bold text-foreground">
                {live.lastOrder.trim() || "No orders yet"}
              </span>
            }
          />
          <ListRow
            title="Balance you owe"
            subtitle="Open supplier bills"
            trailing={
              <span
                className={cn(
                  "font-display text-base font-extrabold tabular-nums",
                  live.balanceOwed > 0
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-emerald-700 dark:text-emerald-400",
                )}
              >
                {formatPhp(live.balanceOwed)}
              </span>
            }
          />
        </GroupCard>
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Suppliers"
        subtitle="Manage your vendors, contact info, and open balances."
        backTo="/more"
        right={<InlineAddButton label="Add supplier" onClick={() => setOpenAdd(true)} />}
      />

      <div className="grid grid-cols-2 items-stretch gap-3 sm:gap-4">
        <GroupCard className="p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <Users className="size-4 shrink-0 text-primary dark:text-blue-400" />
            <span>Total suppliers</span>
          </div>
          <p className="mt-2 font-display text-xl font-extrabold tabular-nums text-foreground sm:text-2xl">
            {state.suppliers.length}
          </p>
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            {state.suppliers.length === 0
              ? "Add your first vendor"
              : `${summary.owesCount} with balance · ${summary.paidCount} paid up`}
          </p>
        </GroupCard>

        <GroupCard className="p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <Wallet
              className={cn(
                "size-4 shrink-0",
                summary.totalOwed > 0
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-emerald-600 dark:text-emerald-400",
              )}
            />
            <span>Total you owe</span>
          </div>
          <p
            className={cn(
              "mt-2 break-words font-display text-xl font-extrabold tabular-nums sm:text-2xl",
              summary.totalOwed > 0
                ? "text-amber-700 dark:text-amber-400"
                : "text-emerald-700 dark:text-emerald-400",
            )}
          >
            {formatPhp(summary.totalOwed)}
          </p>
          <p className="mt-1 text-xs font-medium text-muted-foreground">
            {summary.owesCount > 0
              ? `Across ${summary.owesCount} supplier${summary.owesCount === 1 ? "" : "s"}`
              : "All suppliers paid up"}
          </p>
        </GroupCard>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3">
        <SearchField
          className="flex-1"
          value={search}
          onChange={setSearch}
          placeholder="Search by supplier, contact, or phone"
        />
        <button
          type="button"
          onClick={() => navigate({ to: "/supplier-returns" as never })}
          className="inline-flex h-13 shrink-0 items-center gap-2 whitespace-nowrap rounded-[20px] bg-card px-4 text-sm font-bold text-foreground shadow-[var(--shadow-card)] ring-1 ring-border transition hover:bg-muted/60"
        >
          <RotateCcw className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span>Returns</span>
        </button>
      </div>

      <FilterPills<SupplierFilter>
        singleRow
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All (${state.suppliers.length})` },
          { id: "owes", label: `You owe (${summary.owesCount})` },
          { id: "paid", label: `Paid up (${summary.paidCount})` },
        ]}
      />

      <GroupCard>
        {state.suppliers.length === 0 ? (
          <div className="p-8 text-center">
            <p className="font-display text-lg font-bold text-foreground">No suppliers yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Add your suppliers to track orders, contact numbers, and open balances.
            </p>
            <div className="mt-5 flex justify-center">
              <PrimaryButton inline onClick={() => setOpenAdd(true)}>
                Add supplier
              </PrimaryButton>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center">
            <p className="font-display text-lg font-bold text-foreground">No matching suppliers</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Try another search term or clear your active filter.
            </p>
            <div className="mt-5 flex justify-center">
              <PrimaryButton
                inline
                variant="white"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                Clear filters
              </PrimaryButton>
            </div>
          </div>
        ) : (
          filtered.map((sup) => (
            <ListRow
              key={sup.id}
              onClick={() => setSelected(sup)}
              leading={
                <IconTile tone="amber" rounded="full">
                  {getSupplierInitials(sup.name)}
                </IconTile>
              }
              title={sup.name}
              subtitle={formatSupplierSubtitle(sup)}
              trailing={
                sup.balanceOwed > 0 ? (
                  <StatusPill tone="amber" className="tabular-nums">
                    Owe {formatPhp(sup.balanceOwed)}
                  </StatusPill>
                ) : (
                  <StatusPill tone="green">Paid up</StatusPill>
                )
              }
              showChevron
            />
          ))
        )}
      </GroupCard>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#08122F]/55 p-4 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">Add supplier</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={addSupplier} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Supplier name
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Supplier or company name"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Contact person
                  </label>
                  <input
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    placeholder="Contact person name"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Phone number
                  </label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Mobile or phone number"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
              </GroupCard>
              <PrimaryButton type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save supplier"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
