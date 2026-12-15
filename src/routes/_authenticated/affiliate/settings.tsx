import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { ActionBar, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { PartnerPortalView, type PartnerDashboardData } from "@/components/partner-portal-guard";
import {
  COMMON_PH_BANKS,
  extractPartnerBankDetails,
  formatPartnerBankSummary,
  hasCompletePartnerBankDetails,
  PAYOUT_METHODS,
} from "@/lib/affiliate";
import { updatePartnerProfile } from "@/lib/affiliate.functions";

export const Route = createFileRoute("/_authenticated/affiliate/settings")({
  component: PartnerSettingsPage,
});

function PartnerSettingsForm({ data }: { data: PartnerDashboardData }) {
  const queryClient = useQueryClient();
  const partner = data.partner;
  const existingBank = extractPartnerBankDetails(partner);

  const [displayName, setDisplayName] = useState(String(partner.display_name ?? ""));
  const [email, setEmail] = useState(String(partner.email ?? ""));
  const [payoutMethod, setPayoutMethod] = useState(existingBank.method || "GCash");
  const [bankName, setBankName] = useState(existingBank.bankName || "");
  const [accountName, setAccountName] = useState(existingBank.accountName || "");
  const [accountNumber, setAccountNumber] = useState(existingBank.accountNumber || "");
  const [saving, setSaving] = useState(false);

  const isBankTransfer = payoutMethod === "Bank transfer";
  const effectiveBankName = isBankTransfer ? bankName.trim() : payoutMethod.trim();
  const previewDetails = {
    method: payoutMethod,
    bankName: effectiveBankName,
    accountName: accountName.trim(),
    accountNumber: accountNumber.trim(),
  };
  const complete = hasCompletePartnerBankDetails(previewDetails);

  function handleMethodChange(nextMethod: string) {
    setPayoutMethod(nextMethod);
    if (nextMethod !== "Bank transfer") {
      setBankName(nextMethod);
    } else if (bankName === "GCash" || bankName === "Maya") {
      setBankName("");
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!displayName.trim() || !email.trim()) {
      toast.error("Please enter your name and email.");
      return;
    }
    if (isBankTransfer && !bankName.trim()) {
      toast.error("Please select or enter your bank name.");
      return;
    }
    if (!accountName.trim() || !accountNumber.trim()) {
      toast.error("Please enter your payout account holder name and account number.");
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
          payoutMethod: payoutMethod.trim(),
          bankName: effectiveBankName,
          accountName: accountName.trim(),
          accountNumber: accountNumber.trim(),
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["affiliate"] });
      toast.success("Bank & payout details saved!");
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
          <label className="text-xs font-semibold text-muted-foreground">
            Partner display name
          </label>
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
      </GroupCard>

      <GroupCard className="space-y-4 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-border/70 pb-3">
          <div className="flex items-center gap-2.5">
            <Building2 className="size-4 text-primary" />
            <div>
              <h2 className="text-sm font-bold text-foreground">Bank &amp; payout destination</h2>
              <p className="text-xs text-muted-foreground">
                Visible to Daraven finance admins for scheduled commission payouts.
              </p>
            </div>
          </div>
          {complete && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-3.5" /> Ready
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">Payout method</label>
            <select
              value={payoutMethod}
              onChange={(e) => handleMethodChange(e.target.value)}
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-3.5 text-sm font-semibold text-foreground"
            >
              {PAYOUT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground">
              {isBankTransfer ? "Bank name" : "E-wallet provider"}
            </label>
            {isBankTransfer ? (
              <input
                list="ph-bank-suggestions"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. BPI, BDO Unibank, UnionBank"
                required
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
              />
            ) : (
              <input
                value={effectiveBankName}
                readOnly
                className="mt-1 h-12 w-full rounded-2xl border border-border bg-muted/40 px-4 text-sm font-semibold text-muted-foreground"
              />
            )}
            <datalist id="ph-bank-suggestions">
              {COMMON_PH_BANKS.map((bank) => (
                <option key={bank} value={bank} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-semibold text-muted-foreground">
              Account holder / payee name
            </label>
            <input
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="Exact registered account name"
              required
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-sm font-semibold text-foreground"
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-muted-foreground">
              {isBankTransfer ? "Bank account number" : `${payoutMethod} mobile number`}
            </label>
            <input
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder={isBankTransfer ? "Account number" : "09XXXXXXXXX"}
              required
              className="mt-1 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 font-mono text-sm tabular-nums text-foreground"
            />
          </div>
        </div>

        <div className="rounded-xl border border-border/70 bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground tabular-nums">
          Destination summary:{" "}
          <span className="font-semibold text-foreground">
            {formatPartnerBankSummary(previewDetails)}
          </span>
        </div>
      </GroupCard>

      <ActionBar>
        <PrimaryButton inline type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save payout details"}
        </PrimaryButton>
      </ActionBar>
    </form>
  );
}

function PartnerSettingsPage() {
  return (
    <PartnerPortalView title="Bank & payout info">
      {(data) => <PartnerSettingsForm data={data} />}
    </PartnerPortalView>
  );
}
