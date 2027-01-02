import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { PortalErrorState } from "@/components/portal-states";
import { DataCard, StatusBadge, TableCell, TableRow } from "@/components/portal-table";
import { ShopLoadingState } from "@/components/shop-ui";
import { StatCard } from "@/components/stat-card";
import { Button } from "@/components/ui/button";
import { formatPHP } from "@/lib/billing";
import {
  adminAffiliates,
  createAffiliatePayout,
  reviewAffiliateApplication,
  updateAffiliatePayout,
} from "@/lib/platform-admin.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";

export const Route = createFileRoute("/_authenticated/admin/affiliates")({
  component: AdminAffiliatesPage,
});

type AffiliateApplicationRow = {
  id: string;
  full_name?: string | null;
  company?: string | null;
  website?: string | null;
  email?: string | null;
  status?: string | null;
};

type AffiliatePartnerRow = {
  id: string;
  display_name?: string | null;
  email?: string | null;
  referral_code?: string | null;
  active_count?: number;
  referral_count?: number;
  unbatched_balance?: number;
  status?: string;
};

type AffiliatePayoutRow = {
  id: string;
  partner_name?: string | null;
  amount?: number;
  method?: string | null;
  status?: string;
};

function AdminAffiliatesPage() {
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "affiliates"],
    queryFn: () => adminAffiliates(),
  });

  if (isLoading) {
    return <ShopLoadingState label="Loading affiliate partners..." />;
  }

  if (error || !data) {
    return <PortalErrorState error={error} backTo="/admin" backLabel="Admin home" />;
  }

  async function handleReview(applicationId: string, decision: "approved" | "rejected") {
    setBusyId(applicationId);
    try {
      await reviewAffiliateApplication({ data: { applicationId, decision } });
      toast.success(`Application ${decision}`);
      await queryClient.invalidateQueries({ queryKey: ["admin", "affiliates"] });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update application."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreatePayout(partnerId: string) {
    setBusyId(partnerId);
    try {
      const res = await createAffiliatePayout({ data: { partnerId, overrideMinimum: true } });
      toast.success(`Created payout batch for ${formatPHP(res.amount)}`);
      await queryClient.invalidateQueries({ queryKey: ["admin", "affiliates"] });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not create payout."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkPaid(payoutId: string) {
    setBusyId(payoutId);
    try {
      await updateAffiliatePayout({ data: { payoutId, status: "paid" } });
      toast.success("Payout marked as paid");
      await queryClient.invalidateQueries({ queryKey: ["admin", "affiliates"] });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not update payout."));
    } finally {
      setBusyId(null);
    }
  }

  const applications = data.applications as AffiliateApplicationRow[];
  const partners = data.partners as AffiliatePartnerRow[];
  const payouts = data.payouts as AffiliatePayoutRow[];
  const pendingApps = applications.filter((a) => a.status === "pending");

  return (
    <div className="space-y-6">
      <PageHeader title="Affiliate partners" showUtilities={false} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Active partners" value={String(partners.length)} />
        <StatCard label="Pending applications" value={String(pendingApps.length)} tone="warning" />
        <StatCard label="Next payout date" value={data.nextPayoutDate || "Manual"} />
      </div>

      {pendingApps.length > 0 && (
        <DataCard
          title="Pending applications"
          columns={["Applicant", "Company / Site", "Email", "Actions"]}
          rows={pendingApps}
          empty={{ title: "No pending applications" }}
          renderRow={(app) => (
            <TableRow key={app.id}>
              <TableCell className="font-semibold">{app.full_name}</TableCell>
              <TableCell className="text-xs text-muted-foreground">
                {[app.company, app.website].filter(Boolean).join(" · ") || "—"}
              </TableCell>
              <TableCell className="text-xs">{app.email}</TableCell>
              <TableCell>
                <div className="flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyId === app.id}
                    onClick={() => void handleReview(app.id, "approved")}
                  >
                    <Check className="size-3.5" />
                    Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyId === app.id}
                    onClick={() => void handleReview(app.id, "rejected")}
                  >
                    <X className="size-3.5" />
                    Reject
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          )}
        />
      )}

      <DataCard
        title={`Partners (${partners.length})`}
        columns={["Partner", "Code", "Referrals", "Unbatched", "Status", "Actions"]}
        rows={partners}
        empty={{
          title: "No partners yet",
          description: "Approved affiliate applications appear here.",
        }}
        renderRow={(p) => (
          <TableRow key={p.id}>
            <TableCell>
              <p className="font-semibold text-foreground">{p.display_name}</p>
              <p className="text-xs text-muted-foreground">{p.email}</p>
            </TableCell>
            <TableCell className="font-mono text-xs">{p.referral_code}</TableCell>
            <TableCell className="tabular-nums">
              {p.active_count ?? 0} / {p.referral_count ?? 0}
            </TableCell>
            <TableCell className="font-semibold tabular-nums">
              {formatPHP(p.unbatched_balance ?? 0)}
            </TableCell>
            <TableCell>
              <StatusBadge status={p.status ?? "active"} />
            </TableCell>
            <TableCell>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busyId === p.id || (p.unbatched_balance ?? 0) <= 0}
                onClick={() => void handleCreatePayout(p.id)}
              >
                Create payout
              </Button>
            </TableCell>
          </TableRow>
        )}
      />

      <DataCard
        title={`Payout batches (${payouts.length})`}
        columns={["Partner", "Amount", "Method", "Status", "Action"]}
        rows={payouts}
        empty={{ title: "No payout batches yet" }}
        renderRow={(pay) => (
          <TableRow key={pay.id}>
            <TableCell className="font-semibold">{pay.partner_name}</TableCell>
            <TableCell className="tabular-nums">{formatPHP(pay.amount ?? 0)}</TableCell>
            <TableCell className="text-xs">{pay.method || "—"}</TableCell>
            <TableCell>
              <StatusBadge status={pay.status ?? "pending"} />
            </TableCell>
            <TableCell>
              {pay.status !== "paid" && pay.status !== "cancelled" && (
                <Button
                  type="button"
                  size="sm"
                  disabled={busyId === pay.id}
                  onClick={() => void handleMarkPaid(pay.id)}
                >
                  Mark paid
                </Button>
              )}
            </TableCell>
          </TableRow>
        )}
      />
    </div>
  );
}
