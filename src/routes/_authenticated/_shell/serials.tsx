import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Barcode, X } from "lucide-react";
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
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { useShopStore } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";

export const Route = createFileRoute("/_authenticated/_shell/serials")({
  component: SerialNumbersPage,
});

function SerialNumbersPage() {
  const { state, loading, addSerialNumber } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [filter, setFilter] = useState<"all" | "In stock" | "Sold">("all");
  const [openAdd, setOpenAdd] = useState(false);
  const [serialNumber, setSerialNumber] = useState("");
  const [productId, setProductId] = useState("");
  const [saving, setSaving] = useState(false);

  if (loading) {
    return <ShopLoadingState label="Loading serial numbers..." />;
  }

  const filtered = state.serials.filter((s) => (filter === "all" ? true : s.status === filter));

  async function addSerial(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const targetPid = productId || state.items[0]?.id;
    if (!targetPid || !serialNumber.trim()) {
      toast.error("Select an item and enter a serial number.");
      return;
    }
    setSaving(true);
    try {
      await addSerialNumber(targetPid, serialNumber.trim());
      toast.success("Serial number saved");
      setSerialNumber("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save serial number.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Serial numbers"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Add serial"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setOpenAdd(true)}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add serial numbers" />

      <FilterPills
        value={filter}
        onChange={setFilter}
        options={[
          { id: "all", label: `All ${state.serials.length}` },
          { id: "In stock", label: "In stock" },
          { id: "Sold", label: "Sold" },
        ]}
      />

      <GroupCard>
        {filtered.length === 0 ? (
          <div className="p-7 text-center">
            <h2 className="font-display text-base font-bold text-foreground">
              No serial numbers yet
            </h2>
          </div>
        ) : (
          filtered.map((s) => (
            <ListRow
              key={s.id}
              leading={
                <IconTile tone={s.status === "In stock" ? "green" : "slate"}>
                  <Barcode className="size-5" />
                </IconTile>
              }
              title={s.serialNumber}
              subtitle={s.itemName}
              trailing={
                <StatusPill tone={s.status === "In stock" ? "green" : "slate"}>
                  {s.status}
                </StatusPill>
              }
            />
          ))
        )}
      </GroupCard>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-4 backdrop-blur-xs sm:items-center">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-border/80 bg-background p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-foreground">Add serial number</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                className="grid size-10 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={addSerial} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Item</label>
                  <select
                    value={productId || state.items[0]?.id || ""}
                    onChange={(e) => setProductId(e.target.value)}
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                  >
                    {state.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Serial number
                  </label>
                  <input
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="Enter serial number"
                    className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 font-mono text-sm text-foreground"
                  />
                </div>
              </GroupCard>
              <PrimaryButton
                type="submit"
                disabled={isReadOnly || saving || state.items.length === 0}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {saving ? "Saving..." : "Save serial"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
