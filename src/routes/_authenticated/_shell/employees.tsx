import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { X } from "lucide-react";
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
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/employees")({
  component: StaffPage,
});

const ROLES: StaffMember["role"][] = ["Cashier", "Manager", "Stock person", "Owner"];

function StaffPage() {
  const { state, loading, addStaffMember, formatPhp } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [openAdd, setOpenAdd] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [dailyRate, setDailyRate] = useState("");
  const [role, setRole] = useState<StaffMember["role"]>("Cashier");
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Staff" backTo="/more" />
        <ShopLoadingState />
      </PageStage>
    );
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
    setBusy(true);
    try {
      await addStaffMember({
        name: name.trim(),
        role,
        phone: phone.trim() || undefined,
        email: email.trim() || undefined,
        dailyRate: Math.max(0, Number(dailyRate) || 0),
      });
      toast.success(`Added ${name.trim()} (${role})`);
      setName("");
      setPhone("");
      setEmail("");
      setDailyRate("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add staff member.");
    } finally {
      setBusy(false);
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
              onClick={() => setOpenAdd(true)}
            />
          </div>
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add staff members" />

      {state.staff.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <h2 className="font-display text-lg font-bold text-foreground">No staff members yet</h2>
          <div className="mt-5 flex justify-center">
            <PrimaryButton
              inline
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setOpenAdd(true)}
            >
              Add staff
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <GroupCard>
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
                leading={
                  <IconTile tone={idx % 2 === 0 ? "blue" : "green"} rounded="full">
                    {initials || "ST"}
                  </IconTile>
                }
                title={st.name}
                subtitle={`${st.role}${st.phone ? ` · ${st.phone}` : ""} · ${formatPhp(st.dailyRate)}/day`}
                trailing={
                  <StatusPill tone={st.status === "On shift" ? "green" : "slate"}>
                    {st.invitePending ? "Invited" : st.status}
                  </StatusPill>
                }
              />
            );
          })}
        </GroupCard>
      )}

      {/* 22 Add staff */}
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
                      Daily rate (₱)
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
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={busy || isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                Save staff member
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
