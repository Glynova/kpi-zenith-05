import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { adminTransferOwnership } from "@/lib/platform-admin.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";

export type OwnershipCandidate = {
  id: string;
  email?: string | null;
  full_name?: string | null;
  fullName?: string | null;
};

export function AdminTransferOwnershipDialog({
  open,
  onOpenChange,
  business,
  candidates,
  previousOwnerUserId,
  defaultPreviousOwnerAction = "demote",
  onTransferred,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  business: { id: string; name: string; owner_user_id?: string | null } | null;
  candidates: OwnershipCandidate[];
  previousOwnerUserId?: string | null;
  defaultPreviousOwnerAction?: "demote" | "remove";
  onTransferred?: () => void;
}) {
  const queryClient = useQueryClient();
  const excludedOwnerId = previousOwnerUserId ?? business?.owner_user_id ?? null;

  const availableCandidates = useMemo(
    () => candidates.filter((c) => c.id !== excludedOwnerId),
    [candidates, excludedOwnerId],
  );

  const [newOwnerUserId, setNewOwnerUserId] = useState("");
  const [previousOwnerAction, setPreviousOwnerAction] = useState<"demote" | "remove">(
    defaultPreviousOwnerAction,
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNewOwnerUserId(availableCandidates[0]?.id ?? "");
    setPreviousOwnerAction(defaultPreviousOwnerAction);
  }, [open, availableCandidates, defaultPreviousOwnerAction]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!business?.id) return;
    if (!newOwnerUserId) {
      toast.error("Select a new owner account.");
      return;
    }

    setSaving(true);
    try {
      await adminTransferOwnership({
        data: {
          businessId: business.id,
          newOwnerUserId,
          previousOwnerAction,
          previousOwnerUserId: excludedOwnerId ?? undefined,
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
      ]);
      toast.success(`Ownership of ${business.name} updated.`);
      onOpenChange(false);
      onTransferred?.();
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not transfer ownership."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Transfer shop ownership</DialogTitle>
          <DialogDescription>
            {business
              ? `Assign a new primary owner for ${business.name}.`
              : "Assign a new primary owner."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-foreground">New owner account</span>
            <select
              value={newOwnerUserId}
              onChange={(e) => setNewOwnerUserId(e.target.value)}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
            >
              <option value="">Select user account...</option>
              {availableCandidates.map((u) => {
                const name = u.full_name?.trim() || u.fullName?.trim();
                const label = name ? `${name} (${u.email ?? u.id})` : u.email || u.id;
                return (
                  <option key={u.id} value={u.id}>
                    {label}
                  </option>
                );
              })}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-foreground">Previous owner access</span>
            <select
              value={previousOwnerAction}
              onChange={(e) => setPreviousOwnerAction(e.target.value as "demote" | "remove")}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
            >
              <option value="demote">Change previous owner to Admin</option>
              <option value="remove">Remove previous owner from this shop</option>
            </select>
          </label>

          {availableCandidates.length === 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              No other registered users are available to receive ownership. Deactivate the shop
              instead if it is no longer needed.
            </p>
          )}

          <DialogFooter>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !newOwnerUserId}
              className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {saving ? "Transferring..." : "Transfer ownership"}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
