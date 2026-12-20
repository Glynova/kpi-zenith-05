import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowDownLeft, FileText, Mail, Pencil, Phone, Scale, Star, X } from "lucide-react";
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
import { useShopStore, type ShopCustomer } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { formatPhTin } from "@/lib/tax/withholding";

export const Route = createFileRoute("/_authenticated/_shell/customers")({
  component: CustomersPage,
});

const AVATAR_TONES = ["blue", "amber", "pink", "green", "violet"] as const;

function CustomersPage() {
  const navigate = useNavigate();
  const { state, loading, createCustomer, updateCustomer, collectCustomerBalance, formatPhp } =
    useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { isPhilippines, selectableApAtcs } = usePhTaxConfig(state.businessId, state.country);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "owes">("all");
  const [selected, setSelected] = useState<ShopCustomer | null>(null);
  const [openAdd, setOpenAdd] = useState(false);
  const [openEditTax, setOpenEditTax] = useState(false);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [tin, setTin] = useState("");
  const [address, setAddress] = useState("");
  const [isWithholdingAgent, setIsWithholdingAgent] = useState(false);
  const [defaultCwtAtc, setDefaultCwtAtc] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [saving, setSaving] = useState(false);

  // Edit tax modal state
  const [editTin, setEditTin] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [editWhtAgent, setEditWhtAgent] = useState(false);
  const [editDefaultAtc, setEditDefaultAtc] = useState("");

  if (loading) {
    return <ShopLoadingState label="Loading customers..." />;
  }

  const owesCount = state.customers.filter((c) => c.balanceOwed > 0).length;
  const filtered = state.customers.filter((c) => {
    if (filter === "owes" && c.balanceOwed <= 0) return false;
    const q = search.trim().toLowerCase();
    return (
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      (c.tin ?? "").toLowerCase().includes(q)
    );
  });

  async function addCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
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
        ...(isPhilippines
          ? {
              tin: formatPhTin(tin) || tin.trim() || undefined,
              address: address.trim() || undefined,
              isWithholdingAgent,
              defaultCwtAtc: defaultCwtAtc || null,
            }
          : {}),
      });
      toast.success(`Added ${name.trim()}`);
      setName("");
      setPhone("");
      setEmail("");
      setTin("");
      setAddress("");
      setIsWithholdingAgent(false);
      setDefaultCwtAtc("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save customer.");
    } finally {
      setSaving(false);
    }
  }

  function openEditTaxModal(cust: ShopCustomer) {
    setEditTin(cust.tin ?? "");
    setEditAddress(cust.address ?? "");
    setEditWhtAgent(Boolean(cust.isWithholdingAgent));
    setEditDefaultAtc(cust.defaultCwtAtc ?? "");
    setOpenEditTax(true);
  }

  async function handleSaveCustomerTax(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!selected) return;
    setSaving(true);
    try {
      await updateCustomer(selected.id, {
        tin: formatPhTin(editTin) || editTin.trim(),
        address: editAddress.trim(),
        isWithholdingAgent: editWhtAgent,
        defaultCwtAtc: editDefaultAtc || null,
      });
      toast.success("Updated customer BIR tax profile.");
      setOpenEditTax(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update customer tax profile.");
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

        <ReadOnlyUpgradeNotice actionLabel="edit customers or collect balances" />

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

        {isPhilippines && (
          <GroupCard className="space-y-2 p-4">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <Scale className="size-4 text-primary" />
                <div>
                  <h2 className="text-sm font-bold text-foreground">
                    BIR Tax Profile (CWT / 2307)
                  </h2>
                </div>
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
                <dt className="text-muted-foreground">Client TIN</dt>
                <dd className="font-mono font-bold text-foreground">{live.tin || "Not set"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Withholding Agent</dt>
                <dd className="font-bold text-foreground">
                  {live.isWithholdingAgent ? "Yes (Withholds CWT)" : "No"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Default CWT ATC</dt>
                <dd className="font-mono font-bold text-foreground">
                  {live.defaultCwtAtc || "None set"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Registered Address</dt>
                <dd className="font-semibold text-foreground">{live.address || "Not set"}</dd>
              </div>
            </dl>
          </GroupCard>
        )}

        {live.balanceOwed > 0 && (
          <GroupCard className="space-y-3 p-5">
            <h2 className="text-sm font-bold text-foreground">
              Record payment ({formatPhp(live.balanceOwed)} owed)
            </h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="number"
                disabled={isReadOnly}
                value={payAmount || String(live.balanceOwed)}
                onChange={(e) => setPayAmount(e.target.value)}
                className="h-12 flex-1 rounded-2xl border border-border bg-input-bg px-4 font-display text-lg font-bold tabular-nums text-foreground disabled:opacity-60"
              />
              <button
                type="button"
                disabled={isReadOnly || saving}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={async () => {
                  if (isReadOnly) {
                    toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
                    return;
                  }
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
                className="inline-flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ArrowDownLeft className="size-4" />
                {saving ? "Saving..." : "Mark paid"}
              </button>
            </div>
            {isPhilippines && (
              <span className="block text-xs text-muted-foreground">
                Recording CWT / Form 2307?{" "}
                <button
                  type="button"
                  onClick={() => navigate({ to: "/receivables" })}
                  className="font-bold text-primary hover:underline"
                >
                  Open Owed to you
                </button>
              </span>
            )}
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
                  Edit Customer Tax Profile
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
              <form onSubmit={handleSaveCustomerTax} className="space-y-4">
                <GroupCard className="space-y-3 p-4">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Client TIN (000-000-000-000)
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
                      placeholder="Registered address"
                      className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                    />
                  </div>
                  <label className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs font-semibold text-foreground">
                    <input
                      type="checkbox"
                      checked={editWhtAgent}
                      onChange={(e) => setEditWhtAgent(e.target.checked)}
                      className="size-4 accent-primary"
                    />
                    Client is a Withholding Agent (withholds CWT / issues 2307)
                  </label>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Default CWT ATC
                    </label>
                    <select
                      value={editDefaultAtc}
                      onChange={(e) => setEditDefaultAtc(e.target.value)}
                      className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                    >
                      <option value="">None (choose per collection)</option>
                      {selectableApAtcs.map((atc) => (
                        <option key={atc.atcCode} value={atc.atcCode}>
                          {atc.atcCode} ({atc.rate}%) — {atc.name}
                        </option>
                      ))}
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
        title="Customers"
        backTo="/more"
        right={
          <InlineAddButton
            label="Add customer"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setOpenAdd(true)}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add or edit customers" />

      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="Search by name, phone, or TIN"
      />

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
          <div className="flex flex-col items-center p-7 text-center">
            <h2 className="font-display text-base font-bold text-foreground">No customers yet</h2>
          </div>
        ) : (
          filtered.map((cust, i) => {
            const initials = cust.name
              .split(" ")
              .slice(0, 2)
              .map((w) => w[0])
              .join("")
              .toUpperCase();
            const subtitleParts = [
              `Last visit ${cust.lastVisit}`,
              isPhilippines && cust.tin ? `TIN ${cust.tin}` : undefined,
              isPhilippines && cust.isWithholdingAgent ? "WHT Agent" : undefined,
            ].filter(Boolean);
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
                subtitle={subtitleParts.join(" · ")}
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
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[14px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">Add customer</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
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

                {isPhilippines && (
                  <div className="space-y-3 border-t border-border pt-3">
                    <h3 className="text-xs font-bold text-foreground">
                      BIR Tax Profile (CWT / 2307)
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
                        placeholder="Client registered address"
                        className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm text-foreground"
                      />
                    </div>
                    <label className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs font-semibold text-foreground">
                      <input
                        type="checkbox"
                        checked={isWithholdingAgent}
                        onChange={(e) => setIsWithholdingAgent(e.target.checked)}
                        className="size-4 accent-primary"
                      />
                      Client is a Withholding Agent (withholds CWT)
                    </label>
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Default CWT ATC
                      </label>
                      <select
                        value={defaultCwtAtc}
                        onChange={(e) => setDefaultCwtAtc(e.target.value)}
                        className="mt-1 h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                      >
                        <option value="">None (choose per collection)</option>
                        {selectableApAtcs.map((atc) => (
                          <option key={atc.atcCode} value={atc.atcCode}>
                            {atc.atcCode} ({atc.rate}%) — {atc.name}
                          </option>
                        ))}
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
                {saving ? "Saving..." : "Save customer"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
