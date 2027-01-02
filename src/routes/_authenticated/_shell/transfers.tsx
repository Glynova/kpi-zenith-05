import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowRightLeft, Building2, Plus } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/transfers")({
  component: StockTransfersPage,
});

function StockTransfersPage() {
  const { state, loading, moveStock, createBranch } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const destinationBranches = useMemo(
    () => state.branches.filter((b) => !b.isCurrent),
    [state.branches],
  );

  const [itemId, setItemId] = useState("");
  const [toBranchId, setToBranchId] = useState("");
  const [qty, setQty] = useState("1");
  const [notes, setNotes] = useState("");
  const [moving, setMoving] = useState(false);

  const [branchName, setBranchName] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [addingBranch, setAddingBranch] = useState(false);

  const transferMovements = useMemo(
    () =>
      state.stockMovements.filter(
        (m) =>
          m.rawType.toLowerCase().includes("transfer") ||
          m.typeLabel.toLowerCase().includes("transfer"),
      ),
    [state.stockMovements],
  );

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Stock transfers" backTo="/stock" />
        <ShopLoadingState label="Loading branches and transfers..." />
      </PageStage>
    );
  }

  const effectiveItemId = itemId || state.items[0]?.id || "";
  const effectiveToId = toBranchId || destinationBranches[0]?.id || "";

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const parsedQty = Number(qty);
    if (!effectiveItemId || !effectiveToId || !Number.isFinite(parsedQty) || parsedQty <= 0) {
      toast.error("Choose an item, destination branch, and quantity.");
      return;
    }
    setMoving(true);
    try {
      await moveStock(effectiveItemId, parsedQty, effectiveToId, notes.trim() || undefined);
      toast.success("Stock transferred");
      setQty("1");
      setNotes("");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not transfer stock."));
    } finally {
      setMoving(false);
    }
  }

  async function handleCreateBranch(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!branchName.trim()) {
      toast.error("Enter a branch or warehouse name.");
      return;
    }
    setAddingBranch(true);
    try {
      await createBranch({ name: branchName.trim(), address: branchAddress.trim() });
      toast.success(`Added branch ${branchName.trim()}`);
      setBranchName("");
      setBranchAddress("");
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not add branch."));
    } finally {
      setAddingBranch(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader title="Stock transfers" backTo="/stock" />

      <ReadOnlyUpgradeNotice actionLabel="transfer stock between locations" />

      {destinationBranches.length === 0 ? (
        <GroupCard className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <IconTile tone="blue">
              <Building2 className="size-5" />
            </IconTile>
            <div>
              <h2 className="font-display text-base font-bold text-foreground">
                Add another branch or warehouse
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Create a second location to move stock between your branches or storage rooms.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateBranch} className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="Branch or warehouse name"
              className="h-11 rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
            />
            <input
              type="text"
              value={branchAddress}
              onChange={(e) => setBranchAddress(e.target.value)}
              placeholder="Address (optional)"
              className="h-11 rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
            />
            <div className="sm:col-span-2">
              <PrimaryButton type="submit" inline disabled={isReadOnly || addingBranch}>
                <Plus className="size-4" />
                {addingBranch ? "Adding branch..." : "Add location"}
              </PrimaryButton>
            </div>
          </form>
        </GroupCard>
      ) : (
        <GroupCard className="p-5">
          <form onSubmit={handleTransfer} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Item</label>
                <select
                  value={effectiveItemId}
                  onChange={(e) => setItemId(e.target.value)}
                  className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3 text-[15px] text-foreground"
                >
                  {state.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.stock} {item.sellBy})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Destination location
                </label>
                <select
                  value={effectiveToId}
                  onChange={(e) => setToBranchId(e.target.value)}
                  className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3 text-[15px] text-foreground"
                >
                  {destinationBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-semibold text-muted-foreground">Quantity</label>
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] tabular-nums text-foreground"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Transfer reference"
                  className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground"
                />
              </div>
            </div>

            <PrimaryButton type="submit" disabled={isReadOnly || moving}>
              <ArrowRightLeft className="size-4" />
              {moving ? "Transferring..." : "Transfer stock"}
            </PrimaryButton>
          </form>
        </GroupCard>
      )}

      <div className="space-y-2">
        <h2 className="font-display text-lg font-bold text-foreground">Recent transfers</h2>
        <GroupCard>
          {transferMovements.length === 0 ? (
            <div className="p-7 text-center text-sm text-muted-foreground">
              No stock transfers recorded yet.
            </div>
          ) : (
            transferMovements.map((entry) => (
              <ListRow
                key={entry.id}
                leading={
                  <IconTile tone={entry.direction === "in" ? "green" : "blue"}>
                    <ArrowRightLeft className="size-5" />
                  </IconTile>
                }
                title={entry.itemName}
                subtitle={`${entry.typeLabel} · ${entry.reason || entry.initiatedBy} · ${entry.date}`}
                trailing={
                  <StatusPill tone={entry.signedQuantity > 0 ? "green" : "amber"}>
                    {entry.signedQuantity > 0 ? `+${entry.signedQuantity}` : entry.signedQuantity}{" "}
                    {entry.unit}
                  </StatusPill>
                }
              />
            ))
          )}
        </GroupCard>
      </div>
    </PageStage>
  );
}
