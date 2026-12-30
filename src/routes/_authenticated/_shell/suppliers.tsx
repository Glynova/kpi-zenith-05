import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Pencil, Phone, RotateCcw, Scale, Truck, Users, Wallet, X } from "lucide-react";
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
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { usePhTaxConfig } from "@/components/tax/ewt-calculator-card";
import { useShopStore, type ShopSupplier } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { formatPhTin, isTwaLockedAtc } from "@/lib/tax/withholding";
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

function formatSupplierSubtitle(sup: ShopSupplier, isPhilippines: boolean): string {
  const parts = [
    sup.contact?.trim(),
    sup.phone?.trim(),
    isPhilippines && sup.tin ? `TIN ${sup.tin}` : undefined,
    isPhilippines && sup.defaultEwtAtc ? `ATC ${sup.defaultEwtAtc}` : undefined,
    formatLastOrderText(sup.lastOrder),
  ].filter(Boolean);
  return parts.join(" · ");
}

function formatDetailSubtitle(sup: ShopSupplier): string {
  const parts = [sup.contact?.trim(), sup.phone?.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : "No contact details saved yet";
}

function SuppliersPage() {
  const navigate = useNavigate();
  const { state, loading, createSupplier, updateSupplier, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { isPhilippines, isTwaEnabled, selectableApAtcs } = usePhTaxConfig(
    state.businessId,
    state.country,
  );
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<SupplierFilter>("all");
  const [selected, setSelected] = useState<ShopSupplier | null>(null);
  const [openAdd, setOpenAdd] = useState(false);
  const [openEditTax, setOpenEditTax] = useState(false);

  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [tin, setTin] = useState("");
  const [address, setAddress] = useState("");
  const [vatRegistered, setVatRegistered] = useState(true);
  const [taxpayerClassification, setTaxpayerClassification] = useState<"individual" | "corporate">(
    "corporate",
  );
  const [defaultEwtAtc, setDefaultEwtAtc] = useState("");
  const [saving, setSaving] = useState(false);

  // Edit tax profile modal state
  const [editTin, setEditTin] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editVatRegistered, setEditVatRegistered] = useState(true);
  const [editClassification, setEditClassification] = useState<"individual" | "corporate">(
    "corporate",
  );
  const [editDefaultAtc, setEditDefaultAtc] = useState("");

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
        sup.phone.toLowerCase().includes(q) ||
        (sup.email ?? "").toLowerCase().includes(q) ||
        (sup.tin ?? "").toLowerCase().includes(q)
      );
    });
  }, [filter, search, state.suppliers]);

  if (loading) {
    return <ShopLoadingState label="Loading suppliers..." />;
  }

  async function addSupplier(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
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
        email: email.trim() || undefined,
        ...(isPhilippines
          ? {
              tin: formatPhTin(tin) || tin.trim() || undefined,
              address: address.trim() || undefined,
              vatRegistered,
              taxpayerClassification,
              defaultEwtAtc: defaultEwtAtc || null,
            }
          : {}),
      });
      toast.success(`Added ${name.trim()}`);
      setName("");
      setContact("");
      setPhone("");
      setEmail("");
      setTin("");
      setAddress("");
      setVatRegistered(true);
      setTaxpayerClassification("corporate");
      setDefaultEwtAtc("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save supplier.");
    } finally {
      setSaving(false);
    }
  }

  function openEditTaxModal(sup: ShopSupplier) {
    setEditTin(sup.tin ?? "");
    setEditAddress(sup.address ?? "");
    setEditVatRegistered(sup.vatRegistered !== false);
    setEditClassification(sup.taxpayerClassification ?? "corporate");
    setEditDefaultAtc(sup.defaultEwtAtc ?? "");
    setOpenEditTax(true);
  }

  async function handleSaveSupplierTaxProfile(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!selected) return;
    setSaving(true);
    try {
      await updateSupplier(selected.id, {
        tin: formatPhTin(editTin) || editTin.trim(),
        address: editAddress.trim(),
        vatRegistered: editVatRegistered,
        taxpayerClassification: editClassification,
        defaultEwtAtc: editDefaultAtc || null,
      });
      toast.success("Updated supplier BIR tax profile.");
      setOpenEditTax(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update supplier tax profile.");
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

        <ReadOnlyUpgradeNotice actionLabel="edit suppliers or create orders" />

        <div className="grid grid-cols-2 gap-3">
          {hasPhone ? (
            <a
              href={`tel:${phoneTrimmed}`}
              className="flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-card px-4 text-sm font-bold text-foreground shadow-xs ring-1 ring-border transition hover:bg-muted/60"
            >
              <Phone className="size-4 shrink-0 text-primary dark:text-blue-400" />
              Call supplier
            </a>
          ) : (
            <button
              type="button"
              disabled
              title="No phone number saved"
              className="flex h-12 cursor-not-allowed items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-card px-4 text-sm font-bold text-muted-foreground opacity-55 ring-1 ring-border"
            >
              <Phone className="size-4 shrink-0" />
              No phone saved
            </button>
          )}
          <button
            type="button"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => navigate({ to: "/purchase-orders" })}
            className="flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Truck className="size-4 shrink-0" />
            New order
          </button>
        </div>

        <GroupCard>
          <ListRow
            title="Contact person"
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
            title="Email address"
            trailing={
              <span
                className={cn(
                  "text-sm font-bold",
                  live.email?.trim() ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {live.email?.trim() || "Not added"}
              </span>
            }
          />
          <ListRow
            title="Last order"
            trailing={
              <span className="text-sm font-bold text-foreground">
                {live.lastOrder.trim() || "No orders yet"}
              </span>
            }
          />
          <ListRow
            title="Balance you owe"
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

        {isPhilippines && (
          <GroupCard className="space-y-2 p-4">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Scale className="size-4 text-primary" />
                <h2 className="text-sm font-bold text-foreground">BIR Tax Profile (EWT / 2307)</h2>
              </div>
              <button
                type="button"
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => openEditTaxModal(live)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Pencil className="size-3.5" />
                Edit tax info
              </button>
            </div>
            <dl className="grid grid-cols-1 gap-2 pt-1 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Vendor TIN</dt>
                <dd className="font-mono font-bold text-foreground">{live.tin || "Not set"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">VAT Registration</dt>
                <dd className="font-bold text-foreground">
                  {live.vatRegistered !== false ? "VAT-Registered (12%)" : "Non-VAT"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Payee Classification</dt>
                <dd className="font-bold capitalize text-foreground">
                  {live.taxpayerClassification ?? "corporate"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Default EWT ATC</dt>
                <dd className="font-mono font-bold text-foreground">
                  {live.defaultEwtAtc || "None set"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Registered Address</dt>
                <dd className="font-semibold text-foreground">{live.address || "Not set"}</dd>
              </div>
            </dl>
          </GroupCard>
        )}

        {openEditTax && isPhilippines && (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
            <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
              <div
                aria-hidden="true"
                className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
              />
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-foreground">
                  Edit Supplier Tax Profile
                </h2>
                <button
                  type="button"
                  onClick={() => setOpenEditTax(false)}
                  aria-label="Close modal"
                  className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
                >
                  <X className="size-4" />
                </button>
              </div>
              <form onSubmit={handleSaveSupplierTaxProfile} className="space-y-4">
                <GroupCard className="space-y-3 p-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      TIN (9–12 digits, e.g. 000-000-000-000)
                    </label>
                    <input
                      value={editTin}
                      onChange={(e) => setEditTin(e.target.value)}
                      placeholder="000-000-000-000"
                      className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-sm text-foreground"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Registered Address
                    </label>
                    <input
                      value={editAddress}
                      onChange={(e) => setEditAddress(e.target.value)}
                      placeholder="Complete registered address for Form 2307"
                      className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Payee Type
                      </label>
                      <select
                        value={editClassification}
                        onChange={(e) =>
                          setEditClassification(
                            e.target.value === "individual" ? "individual" : "corporate",
                          )
                        }
                        className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                      >
                        <option value="corporate">Corporate (WC)</option>
                        <option value="individual">Individual (WI)</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        VAT Status
                      </label>
                      <select
                        value={editVatRegistered ? "vat" : "non_vat"}
                        onChange={(e) => setEditVatRegistered(e.target.value === "vat")}
                        className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                      >
                        <option value="vat">VAT-Registered (12%)</option>
                        <option value="non_vat">Non-VAT</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Default EWT ATC
                    </label>
                    <select
                      value={editDefaultAtc}
                      onChange={(e) => setEditDefaultAtc(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                    >
                      <option value="">None (ask per bill)</option>
                      {selectableApAtcs.map((atc) => {
                        const locked = isTwaLockedAtc(atc.atcCode, isTwaEnabled);
                        return (
                          <option key={atc.atcCode} value={atc.atcCode} disabled={locked}>
                            {atc.atcCode} ({atc.rate}%) — {atc.name}
                            {locked ? " [TWA required]" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </GroupCard>
                <PrimaryButton
                  type="submit"
                  disabled={isReadOnly || saving}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                >
                  {saving ? "Saving..." : "Save tax profile"}
                </PrimaryButton>
              </form>
            </div>
          </div>
        )}
      </PageStage>
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Suppliers"
        backTo="/more"
        right={
          <InlineAddButton
            label="Add supplier"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setOpenAdd(true)}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add or edit suppliers" />

      <div className="grid grid-cols-2 items-stretch gap-3 sm:gap-4">
        <GroupCard className="p-4 sm:p-5">
          <dl>
            <dt className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
              <Users className="size-4 shrink-0 text-primary dark:text-blue-400" />
              Total suppliers
            </dt>
            <dd className="mt-2 font-display text-xl font-extrabold tabular-nums text-foreground sm:text-2xl">
              {state.suppliers.length}
            </dd>
            <dd className="mt-1 text-xs font-medium text-muted-foreground">
              {state.suppliers.length === 0
                ? "Add your first vendor"
                : `${summary.owesCount} with balance · ${summary.paidCount} paid up`}
            </dd>
          </dl>
        </GroupCard>

        <GroupCard className="p-4 sm:p-5">
          <dl>
            <dt className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
              <Wallet
                className={cn(
                  "size-4 shrink-0",
                  summary.totalOwed > 0
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-emerald-600 dark:text-emerald-400",
                )}
              />
              Total you owe
            </dt>
            <dd
              className={cn(
                "mt-2 break-words font-display text-xl font-extrabold tabular-nums sm:text-2xl",
                summary.totalOwed > 0
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-emerald-700 dark:text-emerald-400",
              )}
            >
              {formatPhp(summary.totalOwed)}
            </dd>
            <dd className="mt-1 text-xs font-medium text-muted-foreground">
              {summary.owesCount > 0
                ? `Across ${summary.owesCount} supplier${summary.owesCount === 1 ? "" : "s"}`
                : "All suppliers paid up"}
            </dd>
          </dl>
        </GroupCard>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3">
        <SearchField
          className="flex-1"
          value={search}
          onChange={setSearch}
          placeholder="Search by supplier, contact, phone, or TIN"
        />
        <button
          type="button"
          onClick={() => navigate({ to: "/supplier-returns" as never })}
          className="inline-flex h-13 shrink-0 items-center gap-2 whitespace-nowrap rounded-[20px] bg-card px-4 text-sm font-bold text-foreground shadow-[var(--shadow-card)] ring-1 ring-border transition hover:bg-muted/60"
        >
          <RotateCcw className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          Returns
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
          <div className="flex flex-col items-center p-8 text-center">
            <h2 className="font-display text-lg font-bold text-foreground">No suppliers yet</h2>
            <div className="mt-5 flex justify-center">
              <PrimaryButton
                inline
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => setOpenAdd(true)}
              >
                Add supplier
              </PrimaryButton>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center p-8 text-center">
            <h2 className="font-display text-lg font-bold text-foreground">
              No matching suppliers
            </h2>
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
              subtitle={formatSupplierSubtitle(sup, isPhilippines)}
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
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">Add supplier</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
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
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Email address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="orders@supplier.com"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>

                {isPhilippines && (
                  <div className="space-y-3 border-t border-border pt-3">
                    <h3 className="text-xs font-bold text-foreground">
                      BIR Tax Profile (Withholding / 2307)
                    </h3>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        TIN (000-000-000-000)
                      </label>
                      <input
                        value={tin}
                        onChange={(e) => setTin(e.target.value)}
                        placeholder="000-000-000-000"
                        className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-sm text-foreground"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Registered Address
                      </label>
                      <input
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Street, City / Province for Form 2307"
                        className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-xs font-semibold text-muted-foreground">
                          Payee Type
                        </label>
                        <select
                          value={taxpayerClassification}
                          onChange={(e) =>
                            setTaxpayerClassification(
                              e.target.value === "individual" ? "individual" : "corporate",
                            )
                          }
                          className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                        >
                          <option value="corporate">Corporate</option>
                          <option value="individual">Individual</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs font-semibold text-muted-foreground">
                          VAT Status
                        </label>
                        <select
                          value={vatRegistered ? "vat" : "non_vat"}
                          onChange={(e) => setVatRegistered(e.target.value === "vat")}
                          className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                        >
                          <option value="vat">VAT-Registered</option>
                          <option value="non_vat">Non-VAT</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Default EWT ATC
                      </label>
                      <select
                        value={defaultEwtAtc}
                        onChange={(e) => setDefaultEwtAtc(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                      >
                        <option value="">None (choose per bill)</option>
                        {selectableApAtcs.map((atc) => {
                          const locked = isTwaLockedAtc(atc.atcCode, isTwaEnabled);
                          return (
                            <option key={atc.atcCode} value={atc.atcCode} disabled={locked}>
                              {atc.atcCode} ({atc.rate}%) — {atc.name}
                              {locked ? " [TWA required]" : ""}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>
                )}
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={isReadOnly || saving}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {saving ? "Saving..." : "Save supplier"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
