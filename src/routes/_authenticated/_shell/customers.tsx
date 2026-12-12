import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Phone, Mail, ArrowDownLeft, X, Star, FileText } from "lucide-react";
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
import { useShopStore, type ShopCustomer } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/customers")({
  component: CustomersPage,
});

const AVATAR_TONES = ["blue", "amber", "pink", "green", "violet"] as const;

function CustomersPage() {
  const navigate = useNavigate();
  const { state, loading, createCustomer, collectCustomerBalance, formatPhp } = useShopStore();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "owes">("all");
  const [selected, setSelected] = useState<ShopCustomer | null>(null);
  const [openAdd, setOpenAdd] = useState(false);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [saving, setSaving] = useState(false);

  if (loading) {
    return <ShopLoadingState label="Loading customers..." />;
  }

  const owesCount = state.customers.filter((c) => c.balanceOwed > 0).length;
  const filtered = state.customers.filter((c) => {
    if (filter === "owes" && c.balanceOwed <= 0) return false;
    const q = search.trim().toLowerCase();
    return !q || c.name.toLowerCase().includes(q) || c.phone.includes(q);
  });

  async function addCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error("Please enter customer name.");
      return;
    }
    setSaving(true);
    try {
      await createCustomer({
        name: name.trim(),
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
      });
      toast.success(`Added ${name.trim()}`);
      setName("");
      setPhone("");
      setEmail("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save customer.");
    } finally {
      setSaving(false);
    }
  }

  if (selected) {
    const live = state.customers.find((c) => c.id === selected.id) ?? selected;
    return (
      <PageStage size="balanced">
        <BackHeader
          title={live.name}
          subtitle={`Last visit ${live.lastVisit}${live.phone ? ` · ${live.phone}` : ""}`}
          onBack={() => setSelected(null)}
          right={
            live.balanceOwed > 0 ? (
              <StatusPill tone="amber">Owes {formatPhp(live.balanceOwed)}</StatusPill>
            ) : (
              <StatusPill tone="green">Paid up</StatusPill>
            )
          }
        />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <a
            href={live.phone ? `tel:${live.phone}` : "#"}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-card text-sm font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Phone className="size-4 text-primary dark:text-blue-400" />
            Call
          </a>
          <button
            type="button"
            onClick={() => navigate({ to: "/invoices" })}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-card text-sm font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Mail className="size-4 text-primary dark:text-blue-400" />
            Invoice
          </button>
          <button
            type="button"
            onClick={() => navigate({ to: "/loyalty" as never })}
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-card text-sm font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <Star className="size-4 text-gold" />
            Points
          </button>
          <button
            type="button"
            onClick={() =>
              navigate({
                to: "/customer-statement" as never,
                search: { customerId: live.id } as never,
              })
            }
            className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-card text-sm font-semibold text-foreground ring-1 ring-border hover:bg-muted/60"
          >
            <FileText className="size-4 text-primary dark:text-blue-400" />
            Statement
          </button>
        </div>

        {live.balanceOwed > 0 && (
          <GroupCard className="space-y-3 p-5">
            <p className="text-sm font-bold text-foreground">
              Record payment ({formatPhp(live.balanceOwed)} owed)
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="number"
                value={payAmount || String(live.balanceOwed)}
                onChange={(e) => setPayAmount(e.target.value)}
                className="h-12 flex-1 rounded-2xl border border-border bg-input-bg px-4 font-display text-lg font-bold tabular-nums text-foreground"
              />
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  const amt = Number(payAmount) || live.balanceOwed;
                  setSaving(true);
                  try {
                    await collectCustomerBalance(live.id, amt);
                    toast.success(`${live.name} paid ${formatPhp(amt)}`);
                    setPayAmount("");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Could not record payment.");
                  } finally {
                    setSaving(false);
                  }
                }}
                className="inline-flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                <ArrowDownLeft className="size-4" />
                {saving ? "Saving..." : "Mark paid"}
              </button>
            </div>
          </GroupCard>
        )}
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Customers"
        backTo="/more"
        right={<InlineAddButton label="Add customer" onClick={() => setOpenAdd(true)} />}
      />

      <SearchField value={search} onChange={setSearch} placeholder="Search" />

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.customers.length}` },
          { id: "owes", label: `Owes you ${owesCount}` },
        ]}
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="p-7 text-center">
            <p className="font-display text-base font-bold text-foreground">No customers yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Save regular customers and keep track of open balances.
            </p>
          </div>
        ) : (
          filtered.map((cust, i) => {
            const initials = cust.name
              .split(" ")
              .slice(0, 2)
              .map((w) => w[0])
              .join("")
              .toUpperCase();
            return (
              <ListRow
                key={cust.id}
                onClick={() => setSelected(cust)}
                leading={
                  <IconTile tone={AVATAR_TONES[i % AVATAR_TONES.length]} rounded="full">
                    {initials || "C"}
                  </IconTile>
                }
                title={cust.name}
                subtitle={`Last visit ${cust.lastVisit}`}
                trailing={
                  cust.balanceOwed > 0 ? (
                    <StatusPill tone="amber">Owes {formatPhp(cust.balanceOwed)}</StatusPill>
                  ) : (
                    <StatusPill tone="green">Paid up</StatusPill>
                  )
                }
              />
            );
          })
        )}
      </GroupCard>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-4 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[14px] border border-border bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">Add customer</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                className="grid size-10 place-items-center rounded-[10px] bg-card text-foreground ring-1 ring-border"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={addCustomer} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Customer full name"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Phone</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="Mobile number"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Email (optional)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
              </GroupCard>
              <PrimaryButton type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save customer"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
