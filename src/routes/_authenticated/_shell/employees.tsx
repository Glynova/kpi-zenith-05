import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, Eye, EyeOff, KeyRound, Sparkles, Trash2, X } from "lucide-react";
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
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore, type StaffMember } from "@/lib/shop-store";
import { generateRandomStaffPin, sanitizeStaffPinInput, validateStaffPin } from "@/lib/staff-pins";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/employees")({
  component: StaffPage,
});

const ROLES: StaffMember["role"][] = ["Cashier", "Manager", "Stock person", "Owner"];

function StaffPage() {
  const { state, loading, addStaffMember, updateStaffMember, setStaffPin, formatPhp } =
    useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  // Add staff modal state
  const [openAdd, setOpenAdd] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [dailyRate, setDailyRate] = useState("");
  const [role, setRole] = useState<StaffMember["role"]>("Cashier");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);

  // Edit staff & PIN modal state
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editDailyRate, setEditDailyRate] = useState("");
  const [editRole, setEditRole] = useState<StaffMember["role"]>("Cashier");
  const [editPin, setEditPin] = useState("");
  const [showEditPin, setShowEditPin] = useState(false);
  const [editBusy, setEditBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Staff" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  function resetAddForm() {
    setName("");
    setPhone("");
    setEmail("");
    setDailyRate("");
    setRole("Cashier");
    setPin("");
    setShowPin(false);
  }

  function openEditModal(member: StaffMember) {
    setEditingStaff(member);
    setEditName(member.name);
    setEditPhone(member.phone || "");
    setEditEmail(member.email || "");
    setEditDailyRate(member.dailyRate ? String(member.dailyRate) : "");
    setEditRole(member.role);
    setEditPin("");
    setShowEditPin(false);
  }

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!name.trim()) {
      toast.error("Please enter staff name.");
      return;
    }
    const cleanPin = sanitizeStaffPinInput(pin);
    if (cleanPin) {
      const pinErr = validateStaffPin(cleanPin, { required: true });
      if (pinErr) {
        toast.error(pinErr);
        return;
      }
    }
    setBusy(true);
    try {
      await addStaffMember({
        name: name.trim(),
        role,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        dailyRate: Math.max(0, Number(dailyRate) || 0),
        ...(cleanPin ? { pin: cleanPin } : {}),
      });
      toast.success(
        cleanPin
          ? `Added ${name.trim()} (${role}) with dedicated PIN`
          : `Added ${name.trim()} (${role})`,
      );
      resetAddForm();
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add staff member.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStaff) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!editName.trim()) {
      toast.error("Please enter staff name.");
      return;
    }
    const cleanPin = sanitizeStaffPinInput(editPin);
    if (cleanPin) {
      const pinErr = validateStaffPin(cleanPin, { required: true });
      if (pinErr) {
        toast.error(pinErr);
        return;
      }
    }
    setEditBusy(true);
    try {
      await updateStaffMember({
        id: editingStaff.id,
        name: editName.trim(),
        role: editRole,
        phone: editPhone.trim() || undefined,
        email: editEmail.trim() || undefined,
        dailyRate: Math.max(0, Number(editDailyRate) || 0),
        ...(cleanPin ? { pin: cleanPin } : {}),
      });
      toast.success(
        cleanPin ? `Updated ${editName.trim()} and saved new PIN` : `Updated ${editName.trim()}`,
      );
      setEditingStaff(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update staff member.");
    } finally {
      setEditBusy(false);
    }
  }

  async function handleClearPin() {
    if (!editingStaff) return;
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setEditBusy(true);
    try {
      await setStaffPin({ employeeId: editingStaff.id, pin: null });
      toast.success(`Removed PIN for ${editingStaff.name}`);
      setEditingStaff((prev) => (prev ? { ...prev, hasPin: false } : null));
      setEditPin("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove PIN.");
    } finally {
      setEditBusy(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Staff"
        backTo="/more"
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/attendance"
              className="inline-flex h-10 items-center whitespace-nowrap rounded-full bg-secondary px-3.5 text-xs font-semibold text-primary dark:text-blue-300"
            >
              Time &amp; pay
            </Link>
            <InlineAddButton
              label="Add staff"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => {
                resetAddForm();
                setOpenAdd(true);
              }}
            />
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add or edit staff members" />

      {state.staff.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <h2 className="font-display text-lg font-bold text-foreground">No staff members yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
            Add team members and assign each person a 4–6 digit PIN for shift clock-ins, quick
            cashier switching, and manager approvals.
          </p>
          <div className="mt-5 flex justify-center">
            <PrimaryButton
              inline
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => {
                resetAddForm();
                setOpenAdd(true);
              }}
            >
              Add staff
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <GroupCard>
          <div className="border-b border-divider px-4 py-2.5 text-xs font-semibold text-muted-foreground">
            Tap any staff member to edit details or manage their dedicated PIN
          </div>
          {state.staff.map((st, idx) => {
            const initials = st.name
              .split(" ")
              .slice(0, 2)
              .map((w) => w[0])
              .join("")
              .toUpperCase();
            return (
              <ListRow
                key={st.id}
                disabled={isReadOnly}
                onClick={isReadOnly ? undefined : () => openEditModal(st)}
                leading={
                  <IconTile tone={idx % 2 === 0 ? "blue" : "green"} rounded="full">
                    {initials || "ST"}
                  </IconTile>
                }
                title={st.name}
                subtitle={`${st.role}${st.phone ? ` · ${st.phone}` : ""} · ${formatPhp(st.dailyRate)}/day`}
                trailing={
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                        st.hasPin
                          ? "bg-primary/10 text-primary dark:text-blue-300"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      <KeyRound className="size-3" />
                      {st.hasPin ? "PIN set" : "No PIN"}
                    </span>
                    <StatusPill tone={st.status === "On shift" ? "green" : "slate"}>
                      {st.invitePending ? "Invited" : st.status}
                    </StatusPill>
                    {!isReadOnly && (
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    )}
                  </div>
                }
              />
            );
          })}
        </GroupCard>
      )}

      {/* Add staff */}
      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">Add staff</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleAddStaff} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                      Daily rate ({state.currency || "₱"})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={dailyRate}
                      onChange={(e) => setDailyRate(e.target.value)}
                      placeholder="0"
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Email (optional)
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Role</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {ROLES.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRole(r)}
                        className={cn(
                          "h-10 rounded-xl text-xs font-semibold",
                          role === r
                            ? "bg-pill-active text-pill-active-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="add-staff-pin"
                      className="text-xs font-semibold text-muted-foreground"
                    >
                      Dedicated PIN (optional · 4–6 digits)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPin(generateRandomStaffPin(4));
                        setShowPin(true);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    >
                      <Sparkles className="size-3" />
                      Generate
                    </button>
                  </div>
                  <div className="relative mt-1">
                    <input
                      id="add-staff-pin"
                      type={showPin ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => setPin(sanitizeStaffPinInput(e.target.value))}
                      placeholder="4 to 6 digit passcode"
                      className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 pr-11 text-sm font-bold tracking-[0.2em] tabular-nums text-foreground placeholder:tracking-normal placeholder:font-normal"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      aria-label={showPin ? "Hide PIN" : "Show PIN"}
                      className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {showPin ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Unique per team member. Used for shift clock-in, POS cashier switch, and{" "}
                    {role === "Owner" || role === "Manager"
                      ? "manager approvals."
                      : "counter access."}
                  </p>
                </div>
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={busy || isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {busy ? "Saving..." : "Save staff member"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}

      {/* Edit staff & manage dedicated PIN */}
      {editingStaff && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-xl font-bold text-foreground">
                  Edit staff &amp; PIN
                </h2>
                <p className="text-xs text-muted-foreground">{editingStaff.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Name</label>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Full name"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">Phone</label>
                    <input
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="Mobile number"
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Daily rate ({state.currency || "₱"})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={editDailyRate}
                      onChange={(e) => setEditDailyRate(e.target.value)}
                      placeholder="0"
                      className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Email (optional)
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Role</label>
                  <div className="mt-1.5 grid grid-cols-2 gap-2">
                    {ROLES.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setEditRole(r)}
                        className={cn(
                          "h-10 rounded-xl text-xs font-semibold",
                          editRole === r
                            ? "bg-pill-active text-pill-active-foreground"
                            : "bg-muted text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="border-t border-divider pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <label
                        htmlFor="edit-staff-pin"
                        className="text-xs font-semibold text-muted-foreground"
                      >
                        {editingStaff.hasPin ? "Replace dedicated PIN" : "Assign dedicated PIN"}
                      </label>
                      <span className="block text-[11px] text-muted-foreground">
                        {editingStaff.hasPin
                          ? "PIN is active (hidden). Enter 4–6 digits to change."
                          : "No PIN configured yet. Enter 4–6 digits."}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditPin(generateRandomStaffPin(4));
                        setShowEditPin(true);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                    >
                      <Sparkles className="size-3" />
                      Generate
                    </button>
                  </div>
                  <div className="relative mt-2">
                    <input
                      id="edit-staff-pin"
                      type={showEditPin ? "text" : "password"}
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={6}
                      value={editPin}
                      onChange={(e) => setEditPin(sanitizeStaffPinInput(e.target.value))}
                      placeholder={
                        editingStaff.hasPin
                          ? "Leave blank to keep current PIN"
                          : "4 to 6 digit passcode"
                      }
                      className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 pr-11 text-sm font-bold tracking-[0.2em] tabular-nums text-foreground placeholder:tracking-normal placeholder:font-normal"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPin((v) => !v)}
                      aria-label={showEditPin ? "Hide PIN" : "Show PIN"}
                      className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {showEditPin ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  {editingStaff.hasPin && (
                    <button
                      type="button"
                      disabled={editBusy || isReadOnly}
                      onClick={() => void handleClearPin()}
                      className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-destructive hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="size-3.5" />
                      Remove dedicated PIN
                    </button>
                  )}
                </div>
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={editBusy || isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {editBusy ? "Saving..." : "Save changes"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
