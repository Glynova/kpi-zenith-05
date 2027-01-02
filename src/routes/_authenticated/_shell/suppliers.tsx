import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Truck, X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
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
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore, type ShopSupplier } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/suppliers")({
  component: SuppliersPage,
});

function SuppliersPage() {
  const { state, loading, createSupplier, updateSupplier, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ShopSupplier | null>(null);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [tin, setTin] = useState("");
  const [address, setAddress] = useState("");
  const [vatRegistered, setVatRegistered] = useState(true);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return state.suppliers;
    return state.suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.contact.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q) ||
        (s.email ?? "").toLowerCase().includes(q),
    );
  }, [state.suppliers, query]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Suppliers" backTo="/stock" />
        <ShopLoadingState label="Loading suppliers..." />
      </PageStage>
    );
  }

  function openNew() {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setEditing(null);
    setName("");
    setContact("");
    setPhone("");
    setEmail("");
    setTin("");
    setAddress("");
    setVatRegistered(true);
    setModalOpen(true);
  }

  function openEdit(supplier: ShopSupplier) {
    setEditing(supplier);
    setName(supplier.name);
    setContact(supplier.contact ?? "");
    setPhone(supplier.phone ?? "");
    setEmail(supplier.email ?? "");
    setTin(supplier.tin ?? "");
    setAddress(supplier.address ?? "");
    setVatRegistered(supplier.vatRegistered !== false);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!name.trim()) {
      toast.error("Supplier name is required.");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await updateSupplier(editing.id, {
          name: name.trim(),
          contact: contact.trim() || undefined,
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          tin: tin.trim() || undefined,
          address: address.trim() || undefined,
          vatRegistered,
        });
        toast.success(`Updated ${name.trim()}`);
      } else {
        await createSupplier({
          name: name.trim(),
          contact: contact.trim() || undefined,
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          tin: tin.trim() || undefined,
          address: address.trim() || undefined,
          vatRegistered,
        });
        toast.success(`Added ${name.trim()}`);
      }
      setModalOpen(false);
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save supplier."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Suppliers"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Add supplier"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={openNew}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add or edit suppliers" />

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search supplier name, contact, phone, or email"
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="space-y-2 p-8 text-center">
            <Truck className="mx-auto size-8 text-muted-foreground" />
            <h2 className="font-display text-base font-bold text-foreground">
              {state.suppliers.length === 0 ? "No suppliers added yet" : "No matching suppliers"}
            </h2>
          </div>
        ) : (
          filtered.map((supplier) => (
            <ListRow
              key={supplier.id}
              onClick={() => openEdit(supplier)}
              leading={
                <IconTile tone="blue">
                  <Truck className="size-5" />
                </IconTile>
              }
              title={supplier.name}
              subtitle={
                [supplier.contact, supplier.phone, supplier.email].filter(Boolean).join(" · ") ||
                "Tap to add contact details"
              }
              trailing={
                supplier.balanceOwed > 0 ? (
                  <StatusPill tone="amber" className="tabular-nums">
                    Owes {formatPhp(supplier.balanceOwed)}
                  </StatusPill>
                ) : (
                  <StatusPill tone="slate">{supplier.lastOrder || "Active"}</StatusPill>
                )
              }
              showChevron
            />
          ))
        )}
      </GroupCard>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">
                {editing ? "Edit supplier" : "Add supplier"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-3 rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Supplier name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Metro Wholesale Corp."
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Contact person
                    </label>
                    <input
                      type="text"
                      value={contact}
                      onChange={(e) => setContact(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Phone</label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Tax ID / TIN
                    </label>
                    <input
                      type="text"
                      value={tin}
                      onChange={(e) => setTin(e.target.value)}
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                    />
                  </div>
                  <div className="flex items-end pb-2">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
                      <input
                        type="checkbox"
                        checked={vatRegistered}
                        onChange={(e) => setVatRegistered(e.target.checked)}
                        className="size-4 accent-primary"
                      />
                      VAT-registered
                    </label>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Address</label>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
              </div>
              <PrimaryButton type="submit" disabled={isReadOnly || saving}>
                {saving ? "Saving..." : editing ? "Save supplier" : "Add supplier"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
