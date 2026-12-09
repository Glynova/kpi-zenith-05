import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ActionBar, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { PartnerPortalView, type PartnerDashboardData } from "@/components/partner-portal-guard";
import { updatePartnerProfile } from "@/lib/affiliate.functions";

export const Route = createFileRoute("/_authenticated/affiliate/settings")({
  component: PartnerSettingsPage,
});

function PartnerSettingsForm({ data }: { data: PartnerDashboardData }) {
  const queryClient = useQueryClient();
  const partner = data.partner;
  const details = (partner.payout_details ?? {}) as Record<string, string>;

  const [displayName, setDisplayName] = useState(String(partner.display_name ?? ""));
  const [email, setEmail] = useState(String(partner.email ?? ""));
  const [payoutMethod, setPayoutMethod] = useState(String(partner.payout_method ?? "GCash"));
  const [accountNumber, setAccountNumber] = useState(String(details.account_number ?? ""));
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim() || !email.trim()) {
      toast.error("Please enter your name and email.");
      return;
    }
    setSaving(true);
    try {
      await updatePartnerProfile({
        data: {
          displayName: displayName.trim(),
          email: email.trim(),
          company: partner.company ?? undefined,
          website: partner.website ?? undefined,
          payoutMethod: payoutMethod.trim() || undefined,
          payoutDetails: accountNumber.trim()
            ? { ...details, account_number: accountNumber.trim() }
            : details,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["affiliate"] });
      toast.success("Payout info saved!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save payout info.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <GroupCard className="space-y-4 p-5 sm:p-6">
        <div>
          <label className="text-xs font-semibold text-muted-foreground">Account holder name</label>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
            className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-muted-foreground">Partner email</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm text-foreground"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Payout method</label>
            <select
              value={payoutMethod}
              onChange={(e) => setPayoutMethod(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-3.5 text-sm font-semibold text-foreground"
            >
              <option value="GCash">GCash</option>
              <option value="Maya">Maya</option>
              <option value="Bank transfer">Bank transfer</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">
              GCash / account number
            </label>
            <input
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="Mobile or bank account number"
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 font-mono text-sm text-foreground"
            />
          </div>
        </div>
      </GroupCard>
      <ActionBar>
        <PrimaryButton inline type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save payout info"}
        </PrimaryButton>
      </ActionBar>
    </form>
  );
}

function PartnerSettingsPage() {
  return (
    <PartnerPortalView title="Payout info">
      {(data) => <PartnerSettingsForm data={data} />}
    </PartnerPortalView>
  );
}
