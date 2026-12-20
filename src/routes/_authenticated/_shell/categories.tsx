import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { X } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  GroupCard,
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
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/categories")({
  component: ItemGroupsPage,
});

const SWATCHES = [
  { id: "blue", dot: "bg-[#1E40FF]" },
  { id: "amber", dot: "bg-[#E0A32E]" },
  { id: "green", dot: "bg-[#059669]" },
  { id: "pink", dot: "bg-[#DB2777]" },
  { id: "violet", dot: "bg-[#7E22CE]" },
  { id: "red", dot: "bg-[#DC2626]" },
];

function ItemGroupsPage() {
  const { state, loading, createCategory } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [openAdd, setOpenAdd] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [color, setColor] = useState("blue");
  const [saving, setSaving] = useState(false);

  if (loading) {
    return <ShopLoadingState label="Loading item groups..." />;
  }

  async function saveGroup(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (!groupName.trim()) {
      toast.error("Please enter a group name.");
      return;
    }
    setSaving(true);
    try {
      await createCategory(groupName.trim());
      toast.success(`Added ${groupName.trim()}`);
      setGroupName("");
      setOpenAdd(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save group.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Item groups"
        backTo="/stock"
        right={
          <InlineAddButton
            label="Add group"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={() => setOpenAdd(true)}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="add item groups" />

      <GroupCard>
        {state.categories.length === 0 ? (
          <div className="p-7 text-center">
            <h2 className="font-display text-base font-bold text-foreground">No item groups yet</h2>
          </div>
        ) : (
          state.categories.map((cat) => {
            const itemCount = state.items.filter((i) => i.category === cat.name).length;
            const swatch = SWATCHES.find((s) => s.id === cat.color) ?? SWATCHES[0];
            return (
              <ListRow
                key={cat.id}
                leading={<span className={cn("size-4 rounded-full", swatch.dot)} />}
                title={cat.name}
                subtitle={`${itemCount} item${itemCount === 1 ? "" : "s"}`}
                trailing={<StatusPill tone="slate">{itemCount}</StatusPill>}
              />
            );
          })
        )}
      </GroupCard>

      {openAdd && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">Add a group</h2>
              <button
                type="button"
                onClick={() => setOpenAdd(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
              >
                <X className="size-5" />
              </button>
            </div>
            <form onSubmit={saveGroup} className="space-y-4">
              <div className="space-y-4 rounded-2xl bg-card p-4 ring-1 ring-border/80">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">Group name</label>
                  <input
                    type="text"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="Enter group name"
                    className="mt-1 h-12 w-full rounded-xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Pick a color
                  </label>
                  <div className="mt-2 flex flex-wrap gap-3">
                    {SWATCHES.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setColor(s.id)}
                        className={cn(
                          "size-9 rounded-full transition",
                          s.dot,
                          color === s.id ? "scale-110 ring-4 ring-primary/35" : "opacity-75",
                        )}
                      />
                    ))}
                  </div>
                </div>
              </div>
              <PrimaryButton
                type="submit"
                disabled={isReadOnly || saving}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              >
                {saving ? "Saving..." : "Save group"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
