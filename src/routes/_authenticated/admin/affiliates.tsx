import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BadgeDollarSign,
  Banknote,
  Building2,
  CalendarClock,
  CheckCircle2,
  Copy,
  Handshake,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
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
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import {
  COMMISSION_DURATIONS,
  COMMISSION_STATUS_LABEL,
  computeCommissionSplit,
  computeNextPayoutDate,
  formatCommissionMoney,
  formatCurrencyBucket,
  formatPartnerBankSummary,
  formatPayoutScheduleSummary,
  formatScheduleDateLabel,
  normalizeCommissionCurrency,
  PAYOUT_CADENCES,
  PAYOUT_WEEKDAYS,
  toPhpEquivalent,
  type AffiliateDefaultsConfig,
  type CommissionDuration,
  type CommissionLedgerBreakdown,
  type CommissionStatus,
  type PartnerBankDetails,
  type PayoutCadence,
  type PayoutStatus,
} from "@/lib/affiliate";
import {
  adminAffiliates,
  createAffiliatePayout,
  reviewAffiliateApplication,
  setCommissionStatus,
  updateAffiliateDefaults,
  updateAffiliatePartner,
  updateAffiliatePayout,
} from "@/lib/platform-admin.functions";
import { useAdminSession } from "@/lib/use-admin-session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/affiliates")({
  component: AdminAffiliatesPage,
});

type AdminPartnerRow = {
  id: string;
  display_name: string;
  email: string;
  company?: string | null;
  website?: string | null;
  referral_code: string;
  referral_slug?: string | null;
  status: "active" | "suspended" | "revoked";
  commission_rate: number;
  commission_duration: CommissionDuration;
  notes?: string | null;
  referral_count: number;
  active_count: number;
  attributed_revenue: number;
  lifetime_commission: number;
  payout_balance: number;
  unbatched_balance: number;
  currencyBreakdown: CommissionLedgerBreakdown;
  bankDetails: PartnerBankDetails;
  bankComplete: boolean;
  payoutEligibility: {
    eligible: boolean;
    reason: "ok" | "inactive" | "missing_bank" | "below_minimum" | "zero_balance";
    shortfallPhp: number;
  };
};

type AdminPayoutRow = {
  id: string;
  partner_id: string;
  partner_name: string;
  amount: number;
  currency: string;
  status: PayoutStatus;
  method?: string | null;
  reference?: string | null;
  notes?: string | null;
  paid_at?: string | null;
  created_at: string;
  bankDetails?: PartnerBankDetails | null;
};

type AdminCommissionRow = {
  id: string;
  partner_id: string;
  partner_name: string;
  business_id?: string | null;
  business_name?: string | null;
  entry_type?: string | null;
  gross_amount: number;
  discount_amount: number;
  net_amount: number;
  commission_rate: number;
  commission_amount: number;
  currency: string;
  period_index: number;
  status: CommissionStatus;
  payout_id?: string | null;
  created_at: string;
};

type PartnerFilter = "all" | "payout_ready" | "missing_bank" | "suspended";
type ActiveTab = "partners" | "payouts" | "commissions";

function AdminAffiliatesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { capabilities } = useAdminSession();
  const canManageAffiliates = capabilities.canManageAffiliates;
  const canManagePayouts = capabilities.canManagePayouts;
  const canManageDefaults = capabilities.canManageAffiliateDefaults;

  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("partners");
  const [searchQuery, setSearchQuery] = useState("");
  const [partnerFilter, setPartnerFilter] = useState<PartnerFilter>("all");

  // Partner detail & split override modal state
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [editRate, setEditRate] = useState("20");
  const [editDuration, setEditDuration] = useState<CommissionDuration>("lifetime");
  const [editStatus, setEditStatus] = useState<"active" | "suspended" | "revoked">("active");
  const [editNotes, setEditNotes] = useState("");
  const [payoutNotes, setPayoutNotes] = useState("");
  const [overrideMinimum, setOverrideMinimum] = useState(false);

  // Global defaults & payout schedule modal state
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [schedRate, setSchedRate] = useState("20");
  const [schedDuration, setSchedDuration] = useState<CommissionDuration>("lifetime");
  const [schedCadence, setSchedCadence] = useState<PayoutCadence>("monthly");
  const [schedDay, setSchedDay] = useState("15");
  const [schedSecondDay, setSchedSecondDay] = useState("30");
  const [schedWeekday, setSchedWeekday] = useState("5");
  const [schedMinPhp, setSchedMinPhp] = useState("500");
  const [schedOverrideDate, setSchedOverrideDate] = useState("");
  const [schedNote, setSchedNote] = useState("");

  // Payout batch settlement modal state
  const [selectedPayout, setSelectedPayout] = useState<AdminPayoutRow | null>(null);
  const [batchStatus, setBatchStatus] = useState<PayoutStatus>("paid");
  const [batchReference, setBatchReference] = useState("");
  const [batchMethod, setBatchMethod] = useState("");
  const [batchNotes, setBatchNotes] = useState("");

  const query = useQuery({
    queryKey: ["admin", "affiliates"],
    queryFn: () => adminAffiliates(),
  });

  const applications = useMemo(
    () =>
      (
        (query.data?.applications ?? []) as Array<{
          id: string;
          full_name: string;
          email: string;
          company?: string | null;
          website?: string | null;
          status: string;
        }>
      ).filter((a) => a.status === "pending"),
    [query.data?.applications],
  );

  const partners = useMemo(
    () => (query.data?.partners ?? []) as AdminPartnerRow[],
    [query.data?.partners],
  );
  const payouts = useMemo(
    () => (query.data?.payouts ?? []) as AdminPayoutRow[],
    [query.data?.payouts],
  );
  const commissions = useMemo(
    () => (query.data?.commissions ?? []) as AdminCommissionRow[],
    [query.data?.commissions],
  );
  const defaultsConfig = (query.data?.defaultsConfig ?? {
    defaultCommissionRate: 20,
    defaultCommissionDuration: "lifetime",
    payoutSchedule: {
      cadence: "monthly",
      payoutDay: 15,
      secondPayoutDay: 30,
      weekday: 5,
      minPayoutPhp: 500,
      nextPayoutOverrideDate: null,
      scheduleNote: null,
    },
  }) as AffiliateDefaultsConfig;
  const fxRate = Number(query.data?.fxRate ?? 58);
  const nextPayoutDate = (query.data?.nextPayoutDate ?? null) as string | null;

  const selectedPartner = useMemo(
    () => partners.find((p) => p.id === selectedPartnerId) ?? null,
    [partners, selectedPartnerId],
  );

  const unpaidSummary = useMemo(() => {
    const bucket = { php: 0, usd: 0, phpEquivalent: 0 };
    for (const p of partners) {
      const u = p.currencyBreakdown?.unpaid;
      if (!u) continue;
      bucket.php = Math.round((bucket.php + u.php) * 100) / 100;
      bucket.usd = Math.round((bucket.usd + u.usd) * 100) / 100;
      bucket.phpEquivalent = Math.round((bucket.phpEquivalent + u.phpEquivalent) * 100) / 100;
    }
    return bucket;
  }, [partners]);

  const filteredPartners = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return partners.filter((p) => {
      if (partnerFilter === "payout_ready" && !p.payoutEligibility?.eligible) return false;
      if (partnerFilter === "missing_bank" && p.bankComplete) return false;
      if (partnerFilter === "suspended" && p.status === "active") return false;
      if (!q) return true;
      return (
        p.display_name.toLowerCase().includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.referral_code.toLowerCase().includes(q) ||
        (p.referral_slug ?? "").toLowerCase().includes(q) ||
        p.bankDetails.bankName.toLowerCase().includes(q) ||
        p.bankDetails.accountName.toLowerCase().includes(q) ||
        p.bankDetails.accountNumber.toLowerCase().includes(q)
      );
    });
  }, [partners, partnerFilter, searchQuery]);

  if (query.isLoading) {
    return (
      <PageStage size="wide">
        <BackHeader title="Partners & payouts" backTo="/admin" />
        <ShopLoadingState label="Loading partners, splits, and payout schedules..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="wide">
        <BackHeader title="Partners & payouts" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  function openPartnerModal(partner: AdminPartnerRow) {
    setSelectedPartnerId(partner.id);
    setEditRate(String(partner.commission_rate ?? defaultsConfig.defaultCommissionRate));
    setEditDuration(partner.commission_duration ?? defaultsConfig.defaultCommissionDuration);
    setEditStatus(partner.status);
    setEditNotes(partner.notes ?? "");
    setPayoutNotes("");
    setOverrideMinimum(false);
  }

  function openScheduleModal() {
    setSchedRate(String(defaultsConfig.defaultCommissionRate));
    setSchedDuration(defaultsConfig.defaultCommissionDuration);
    setSchedCadence(defaultsConfig.payoutSchedule.cadence);
    setSchedDay(String(defaultsConfig.payoutSchedule.payoutDay));
    setSchedSecondDay(String(defaultsConfig.payoutSchedule.secondPayoutDay));
    setSchedWeekday(String(defaultsConfig.payoutSchedule.weekday));
    setSchedMinPhp(String(defaultsConfig.payoutSchedule.minPayoutPhp));
    setSchedOverrideDate(defaultsConfig.payoutSchedule.nextPayoutOverrideDate ?? "");
    setSchedNote(defaultsConfig.payoutSchedule.scheduleNote ?? "");
    setScheduleModalOpen(true);
  }

  function openPayoutBatchModal(payout: AdminPayoutRow) {
    setSelectedPayout(payout);
    setBatchStatus(payout.status === "pending" ? "paid" : payout.status);
    setBatchReference(payout.reference ?? "");
    setBatchMethod(payout.method ?? payout.bankDetails?.method ?? "");
    setBatchNotes(payout.notes ?? "");
  }

  async function handleReview(
    applicationId: string,
    name: string,
    decision: "approved" | "rejected",
  ) {
    setBusyId(applicationId);
    try {
      await reviewAffiliateApplication({ data: { applicationId, decision } });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(decision === "approved" ? `Approved ${name}` : `Declined ${name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update application.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSavePartner(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPartner) return;
    const rateNum = Number(editRate);
    if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
      toast.error("Commission rate must be between 0% and 100%.");
      return;
    }
    setBusyId(`partner:${selectedPartner.id}`);
    try {
      await updateAffiliatePartner({
        data: {
          partnerId: selectedPartner.id,
          status: editStatus,
          commissionRate: rateNum,
          commissionDuration: editDuration,
          notes: editNotes.trim(),
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Updated split & settings for ${selectedPartner.display_name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update partner.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreatePayoutBatch() {
    if (!selectedPartner) return;
    setBusyId(`payout:${selectedPartner.id}`);
    try {
      const res = await createAffiliatePayout({
        data: {
          partnerId: selectedPartner.id,
          notes: payoutNotes.trim() || undefined,
          overrideMinimum,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(
        `Created payout batch (${formatCommissionMoney(res.amount, "PHP")}) for ${selectedPartner.display_name}`,
      );
      setPayoutNotes("");
      setSelectedPartnerId(null);
      setActiveTab("payouts");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create payout batch.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveSchedule(e: React.FormEvent) {
    e.preventDefault();
    const rateNum = Number(schedRate);
    const minPhpNum = Number(schedMinPhp);
    const dayNum = Math.trunc(Number(schedDay));
    const secondDayNum = Math.trunc(Number(schedSecondDay));
    const weekdayNum = Math.trunc(Number(schedWeekday));
    if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100) {
      toast.error("Default commission rate must be between 0% and 100%.");
      return;
    }
    if (!Number.isFinite(minPhpNum) || minPhpNum < 0) {
      toast.error("Minimum payout threshold must be 0 or higher.");
      return;
    }
    if (schedOverrideDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(schedOverrideDate.trim())) {
      toast.error("Override payout date must be in YYYY-MM-DD format.");
      return;
    }

    setBusyId("schedule");
    try {
      await updateAffiliateDefaults({
        data: {
          rate: rateNum,
          duration: schedDuration,
          payoutCadence: schedCadence,
          payoutDay: Math.min(31, Math.max(1, dayNum || 15)),
          secondPayoutDay: Math.min(31, Math.max(1, secondDayNum || 30)),
          weekday: Math.min(6, Math.max(0, weekdayNum)),
          minPayoutPhp: minPhpNum,
          nextPayoutOverrideDate: schedOverrideDate.trim() || null,
          scheduleNote: schedNote.trim() || null,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      await queryClient.invalidateQueries({ queryKey: ["affiliate"] });
      toast.success("Commission defaults & payout schedule saved!");
      setScheduleModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save schedule settings.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpdatePayoutBatch(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPayout) return;
    setBusyId(`batch:${selectedPayout.id}`);
    try {
      await updateAffiliatePayout({
        data: {
          payoutId: selectedPayout.id,
          status: batchStatus,
          reference: batchReference.trim(),
          method: batchMethod.trim(),
          notes: batchNotes.trim(),
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      await queryClient.invalidateQueries({ queryKey: ["affiliate"] });
      toast.success(`Payout batch marked ${batchStatus}`);
      setSelectedPayout(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update payout batch.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleQuickCommissionStatus(
    commissionId: string,
    status: "pending" | "approved" | "paid" | "cancelled",
  ) {
    setBusyId(`comm:${commissionId}`);
    try {
      await setCommissionStatus({ data: { commissionIds: [commissionId], status } });
      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      toast.success(`Commission marked ${status}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update commission status.");
    } finally {
      setBusyId(null);
    }
  }

  const readyPartnersCount = partners.filter((p) => p.payoutEligibility?.eligible).length;
  const activePartnersCount = partners.filter((p) => p.status === "active").length;
  const unpaidFormatted = formatCurrencyBucket(unpaidSummary);
  const previewNextScheduleDate = computeNextPayoutDate({
    cadence: schedCadence,
    payoutDay: Math.min(31, Math.max(1, Math.trunc(Number(schedDay) || 15))),
    secondPayoutDay: Math.min(31, Math.max(1, Math.trunc(Number(schedSecondDay) || 30))),
    weekday: Math.min(6, Math.max(0, Math.trunc(Number(schedWeekday) || 5))),
    minPayoutPhp: Number(schedMinPhp) || 0,
    nextPayoutOverrideDate: schedOverrideDate.trim() || null,
    scheduleNote: schedNote.trim() || null,
  });

  const hasNothing =
    applications.length === 0 &&
    partners.length === 0 &&
    payouts.length === 0 &&
    commissions.length === 0;

  return (
    <PageStage size="wide">
      <BackHeader
        title="Partners & payouts"
        subtitle={`${partners.length} partner${partners.length === 1 ? "" : "s"} · ${defaultsConfig.defaultCommissionRate}% · ₱${fxRate.toFixed(2)}/USD`}
        backTo="/admin"
        right={
          canManageDefaults ? (
            <button
              type="button"
              onClick={openScheduleModal}
              className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <SlidersHorizontal className="size-3.5" />
              Defaults &amp; schedule
            </button>
          ) : undefined
        }
      />

      {/* Executive Summary Bar */}
      <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-card p-4 sm:grid-cols-4 sm:p-5">
        <div>
          <dt className="text-xs text-muted-foreground">Active partners</dt>
          <dd className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
            {activePartnersCount}
            <span className="ml-1 text-xs font-medium text-muted-foreground">
              / {partners.length}
            </span>
          </dd>
          <dd className="mt-0.5 text-[11px] text-muted-foreground">
            {applications.length} pending review
          </dd>
        </div>

        <div>
          <dt className="text-xs text-muted-foreground">Unpaid commissions due</dt>
          <dd className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
            {unpaidFormatted.primary}
          </dd>
          <dd className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
            {unpaidFormatted.detail ?? "All PHP native"}
          </dd>
        </div>

        <div>
          <dt className="text-xs text-muted-foreground">Next scheduled payout</dt>
          <dd className="mt-1 font-display text-xl font-bold text-foreground tabular-nums">
            {formatScheduleDateLabel(nextPayoutDate)}
          </dd>
          <dd className="mt-0.5 text-[11px] text-muted-foreground">
            {formatPayoutScheduleSummary(defaultsConfig.payoutSchedule)}
          </dd>
        </div>

        <div>
          <dt className="text-xs text-muted-foreground">Payout eligibility</dt>
          <dd className="mt-1 font-display text-2xl font-bold text-primary tabular-nums">
            {readyPartnersCount}
          </dd>
          <dd className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
            Ready (&ge; ₱
            {Math.round(defaultsConfig.payoutSchedule.minPayoutPhp).toLocaleString("en-PH")} + bank)
          </dd>
        </div>
      </dl>

      {applications.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-bold uppercase tracking-[0.06em] text-muted-foreground">
            Pending applications ({applications.length})
          </h2>
          <GroupCard>
            {applications.map((app) => (
              <ListRow
                key={app.id}
                leading={
                  <IconTile tone="amber" rounded="full">
                    {app.full_name.slice(0, 2).toUpperCase()}
                  </IconTile>
                }
                title={app.full_name}
                subtitle={[app.email, app.company, app.website].filter(Boolean).join(" · ")}
                trailing={
                  canManageAffiliates ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === app.id}
                        onClick={() => void handleReview(app.id, app.full_name, "approved")}
                        className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        Approve ({defaultsConfig.defaultCommissionRate}%)
                      </button>
                      <button
                        type="button"
                        disabled={busyId === app.id}
                        onClick={() => void handleReview(app.id, app.full_name, "rejected")}
                        className="rounded-xl bg-muted px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-destructive/15 hover:text-destructive disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  ) : (
                    <StatusPill tone="amber">Pending</StatusPill>
                  )
                }
              />
            ))}
          </GroupCard>
        </section>
      )}

      {hasNothing ? (
        <PortalGuidanceCard
          icon={Handshake}
          title="No partners or applications yet"
          actionLabel="Manage promo codes"
          onAction={() => navigate({ to: "/admin/promo-codes" })}
        />
      ) : (
        <div className="space-y-4">
          {/* Sub-navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-xl border border-border bg-card p-1">
              {(
                [
                  { id: "partners", label: `Partners (${partners.length})` },
                  { id: "payouts", label: `Payout batches (${payouts.length})` },
                  { id: "commissions", label: `Commission ledger (${commissions.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    activeTab === tab.id
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === "partners" && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search partner, handle, bank..."
                    className="h-9 w-56 rounded-xl border border-border bg-input-bg pr-3 pl-8 text-xs text-foreground"
                  />
                </div>
                <select
                  value={partnerFilter}
                  onChange={(e) => setPartnerFilter(e.target.value as PartnerFilter)}
                  className="h-9 rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                >
                  <option value="all">All partners</option>
                  <option value="payout_ready">Ready for payout</option>
                  <option value="missing_bank">Missing bank details</option>
                  <option value="suspended">Suspended / revoked</option>
                </select>
              </div>
            )}
          </div>

          {activeTab === "partners" && (
            <GroupCard>
              {filteredPartners.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  No partners match your current filter.
                </div>
              ) : (
                filteredPartners.map((p) => {
                  const unpaidLabel = formatCurrencyBucket(p.currencyBreakdown.unpaid);
                  const earnedLabel = formatCurrencyBucket(p.currencyBreakdown.lifetime);
                  const durationLabel =
                    COMMISSION_DURATIONS.find((d) => d.value === p.commission_duration)?.label ??
                    p.commission_duration;
                  const bankSummary = formatPartnerBankSummary(p.bankDetails);

                  return (
                    <div
                      key={p.id}
                      className="flex flex-col gap-3 border-b border-border/70 px-4 py-4 last:border-b-0 lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <IconTile tone={p.status === "active" ? "violet" : "slate"} rounded="full">
                          {p.display_name.slice(0, 2).toUpperCase()}
                        </IconTile>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-foreground">
                              {p.display_name}
                            </span>
                            <span className="text-xs text-muted-foreground">{p.email}</span>
                            <StatusPill
                              tone={
                                p.status === "active"
                                  ? "green"
                                  : p.status === "suspended"
                                    ? "amber"
                                    : "red"
                              }
                            >
                              {p.status}
                            </StatusPill>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                            <span>
                              {p.referral_slug ? `@${p.referral_slug} · ` : ""}Code{" "}
                              {p.referral_code}
                            </span>
                            <span>
                              Split:{" "}
                              <strong className="text-foreground">
                                {Number(p.commission_rate)}%
                              </strong>{" "}
                              ({durationLabel})
                            </span>
                            <span>
                              {p.referral_count} signup{p.referral_count === 1 ? "" : "s"} (
                              {p.active_count} paid)
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                            <Building2 className="size-3.5 shrink-0 text-muted-foreground" />
                            {p.bankComplete ? (
                              <span className="font-mono text-foreground">{bankSummary}</span>
                            ) : (
                              <span className="font-medium text-amber-600 dark:text-amber-400">
                                {bankSummary} (incomplete)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-4 lg:justify-end">
                        <div className="text-left lg:text-right tabular-nums">
                          <div className="text-[11px] text-muted-foreground">
                            Lifetime {earnedLabel.primary}
                            {earnedLabel.detail ? ` (${earnedLabel.detail})` : ""}
                          </div>
                          <div className="text-sm font-bold text-foreground">
                            Due: {unpaidLabel.primary}
                          </div>
                          {unpaidLabel.detail && (
                            <div className="text-[11px] text-muted-foreground">
                              {unpaidLabel.detail}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => openPartnerModal(p)}
                          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-background px-3.5 text-xs font-semibold text-foreground hover:bg-muted"
                        >
                          {canManageAffiliates ? "Manage & payout" : "Inspect details"}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </GroupCard>
          )}

          {activeTab === "payouts" && (
            <GroupCard>
              {payouts.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  No payout batches created yet. Open any partner with an unpaid balance to issue a
                  payout batch.
                </div>
              ) : (
                payouts.map((pay) => {
                  const bankText = pay.bankDetails
                    ? formatPartnerBankSummary(pay.bankDetails)
                    : pay.method || "Payout destination";
                  const subtitle = [
                    bankText,
                    pay.reference ? `Ref ${pay.reference}` : null,
                    pay.notes ? pay.notes : null,
                    new Date(pay.created_at).toLocaleDateString("en-PH", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    }),
                  ]
                    .filter(Boolean)
                    .join(" · ");

                  return (
                    <ListRow
                      key={pay.id}
                      onClick={canManagePayouts ? () => openPayoutBatchModal(pay) : undefined}
                      leading={
                        <IconTile
                          tone={
                            pay.status === "paid"
                              ? "green"
                              : pay.status === "failed" || pay.status === "cancelled"
                                ? "red"
                                : "amber"
                          }
                        >
                          <Banknote className="size-5" />
                        </IconTile>
                      }
                      title={`${pay.partner_name} · ${formatCommissionMoney(Number(pay.amount ?? 0), pay.currency ?? "PHP")}`}
                      subtitle={subtitle}
                      trailing={
                        <StatusPill
                          tone={
                            pay.status === "paid"
                              ? "green"
                              : pay.status === "failed" || pay.status === "cancelled"
                                ? "red"
                                : "amber"
                          }
                        >
                          {pay.status}
                        </StatusPill>
                      }
                      showChevron={canManagePayouts}
                    />
                  );
                })
              )}
            </GroupCard>
          )}

          {activeTab === "commissions" && (
            <GroupCard>
              {commissions.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  No commission ledger entries recorded yet.
                </div>
              ) : (
                commissions.map((c) => {
                  const currency = normalizeCommissionCurrency(c.currency);
                  const netAmt = Number(c.net_amount ?? 0);
                  const commAmt = Number(c.commission_amount ?? 0);
                  const rate = Number(c.commission_rate ?? 20);
                  const split = computeCommissionSplit(netAmt, rate);
                  const phpEquiv = toPhpEquivalent(commAmt, currency, fxRate);
                  const tone =
                    c.status === "paid"
                      ? ("green" as const)
                      : c.status === "reversed" || c.status === "cancelled"
                        ? ("red" as const)
                        : ("blue" as const);
                  const equivLabel =
                    currency === "USD" ? ` (≈ ${formatCommissionMoney(phpEquiv, "PHP")})` : "";

                  return (
                    <div
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5 last:border-b-0"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <IconTile tone={tone}>
                          <BadgeDollarSign className="size-5" />
                        </IconTile>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-foreground">
                            {c.partner_name} · {c.business_name ?? "Shop"}
                          </div>
                          <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                            {c.entry_type ?? "earning"} (#{c.period_index}) · Net{" "}
                            {formatCommissionMoney(netAmt, currency)} · Partner {rate}% (
                            {formatCommissionMoney(commAmt, currency)}
                            {equivLabel}) · Daraven {split.platformRate}% (
                            {formatCommissionMoney(split.platformShare, currency)})
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <StatusPill tone={tone}>
                          {formatCommissionMoney(commAmt, currency)} ·{" "}
                          {COMMISSION_STATUS_LABEL[c.status] ?? c.status}
                        </StatusPill>
                        {canManageAffiliates &&
                          c.status === "pending" &&
                          c.entry_type !== "reversal" && (
                            <button
                              type="button"
                              disabled={busyId === `comm:${c.id}`}
                              onClick={() => void handleQuickCommissionStatus(c.id, "approved")}
                              className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted"
                            >
                              Approve
                            </button>
                          )}
                      </div>
                    </div>
                  );
                })
              )}
            </GroupCard>
          )}
        </div>
      )}

      {/* Partner Detail, Bank Details, Split Override & Payout Batch Modal */}
      {selectedPartner && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-xl font-bold text-foreground">
                  {selectedPartner.display_name}
                </h2>
                <p className="break-words text-xs text-muted-foreground tabular-nums">
                  {selectedPartner.email} ·{" "}
                  {selectedPartner.referral_slug ? `@${selectedPartner.referral_slug} · ` : ""}Code{" "}
                  {selectedPartner.referral_code}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPartnerId(null)}
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
                aria-label="Close modal"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-4">
              {/* Verified Bank & Payout Destination Card */}
              <GroupCard className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Building2 className="size-4 text-primary" />
                    <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                      Partner bank &amp; payout details
                    </h3>
                  </div>
                  {selectedPartner.bankComplete ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="size-3.5" /> Complete
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="size-3.5" /> Incomplete
                    </span>
                  )}
                </div>

                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Method</dt>
                    <dd className="text-sm font-semibold text-foreground">
                      {selectedPartner.bankDetails.method || "Not set"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Bank / wallet name</dt>
                    <dd className="text-sm font-semibold text-foreground">
                      {selectedPartner.bankDetails.bankName || "Not set"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Account holder name</dt>
                    <dd className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <span>{selectedPartner.bankDetails.accountName || "Not set"}</span>
                      {selectedPartner.bankDetails.accountName && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(selectedPartner.bankDetails.accountName);
                            toast.success("Copied account holder name");
                          }}
                          className="text-muted-foreground hover:text-foreground"
                          title="Copy account name"
                        >
                          <Copy className="size-3.5" />
                        </button>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-muted-foreground">Account / mobile number</dt>
                    <dd className="flex items-center gap-2 font-mono text-sm font-semibold text-foreground tabular-nums">
                      <span>{selectedPartner.bankDetails.accountNumber || "Not set"}</span>
                      {selectedPartner.bankDetails.accountNumber && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(
                              selectedPartner.bankDetails.accountNumber,
                            );
                            toast.success("Copied account number");
                          }}
                          className="text-muted-foreground hover:text-foreground"
                          title="Copy account number"
                        >
                          <Copy className="size-3.5" />
                        </button>
                      )}
                    </dd>
                  </div>
                </dl>
              </GroupCard>

              {/* Multi-Currency Commission Split Summary */}
              <GroupCard className="p-4">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Revenue &amp; commission split ledger (FX ₱{fxRate.toFixed(2)}/USD)
                </h3>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    {
                      label: "Attributed net",
                      bucket: selectedPartner.currencyBreakdown.attributedRevenue,
                    },
                    {
                      label: `Partner share (${selectedPartner.commission_rate}%)`,
                      bucket: selectedPartner.currencyBreakdown.lifetime,
                    },
                    {
                      label: `Platform retained (${100 - selectedPartner.commission_rate}%)`,
                      bucket: selectedPartner.currencyBreakdown.platformRetained,
                    },
                    {
                      label: "Unbatched balance",
                      bucket: selectedPartner.currencyBreakdown.unbatched,
                    },
                  ].map((item) => {
                    const fmt = formatCurrencyBucket(item.bucket);
                    return (
                      <div key={item.label}>
                        <dt className="text-[11px] text-muted-foreground">{item.label}</dt>
                        <dd className="mt-0.5 text-sm font-bold text-foreground tabular-nums">
                          {fmt.primary}
                        </dd>
                        {fmt.detail && (
                          <dd className="text-[11px] text-muted-foreground tabular-nums">
                            {fmt.detail}
                          </dd>
                        )}
                      </div>
                    );
                  })}
                </dl>
              </GroupCard>

              {/* Commission Split Override & Status Controls */}
              {canManageAffiliates && (
                <form onSubmit={handleSavePartner} className="space-y-3">
                  <GroupCard className="space-y-3 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                      Per-partner commission split &amp; status
                    </h3>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground">
                          Partner split (%)
                        </label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={editRate}
                          onChange={(e) => setEditRate(e.target.value)}
                          className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-bold tabular-nums text-foreground"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground">
                          Duration
                        </label>
                        <select
                          value={editDuration}
                          onChange={(e) => setEditDuration(e.target.value as CommissionDuration)}
                          className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                        >
                          {COMMISSION_DURATIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-muted-foreground">
                          Account status
                        </label>
                        <select
                          value={editStatus}
                          onChange={(e) =>
                            setEditStatus(e.target.value as "active" | "suspended" | "revoked")
                          }
                          className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                        >
                          <option value="active">Active</option>
                          <option value="suspended">Suspended</option>
                          <option value="revoked">Revoked</option>
                        </select>
                      </div>
                    </div>

                    <div className="rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground tabular-nums">
                      Split:{" "}
                      <strong className="text-foreground">
                        {Math.min(100, Math.max(0, Number(editRate) || 0))}%
                      </strong>{" "}
                      partner ·{" "}
                      <strong className="text-foreground">
                        {Math.max(0, 100 - Math.min(100, Math.max(0, Number(editRate) || 0)))}%
                      </strong>{" "}
                      Daraven
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-muted-foreground">
                        Internal admin notes
                      </label>
                      <input
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="Optional rate agreement or review notes"
                        className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                      />
                    </div>

                    <PrimaryButton
                      inline
                      type="submit"
                      disabled={busyId === `partner:${selectedPartner.id}`}
                    >
                      {busyId === `partner:${selectedPartner.id}`
                        ? "Saving..."
                        : "Save partner terms"}
                    </PrimaryButton>
                  </GroupCard>
                </form>
              )}

              {/* Issue Payout Batch Control (Superadmin) */}
              {canManagePayouts && selectedPartner.unbatched_balance > 0 && (
                <GroupCard className="space-y-3 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                      Issue payout batch
                    </h3>
                    <span className="text-sm font-bold text-primary tabular-nums">
                      {formatCommissionMoney(selectedPartner.unbatched_balance, "PHP")}
                    </span>
                  </div>

                  {!selectedPartner.bankComplete && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                      Incomplete bank details
                    </div>
                  )}

                  {selectedPartner.unbatched_balance <
                    defaultsConfig.payoutSchedule.minPayoutPhp && (
                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                      <span>
                        Override min (₱
                        {Math.round(defaultsConfig.payoutSchedule.minPayoutPhp).toLocaleString(
                          "en-PH",
                        )}
                        )
                      </span>
                      <input
                        type="checkbox"
                        checked={overrideMinimum}
                        onChange={(e) => setOverrideMinimum(e.target.checked)}
                        className="size-4 accent-primary"
                      />
                    </label>
                  )}

                  <input
                    value={payoutNotes}
                    onChange={(e) => setPayoutNotes(e.target.value)}
                    placeholder="Optional payout batch note"
                    className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                  />

                  <button
                    type="button"
                    disabled={
                      busyId === `payout:${selectedPartner.id}` ||
                      (selectedPartner.unbatched_balance <
                        defaultsConfig.payoutSchedule.minPayoutPhp &&
                        !overrideMinimum)
                    }
                    onClick={() => void handleCreatePayoutBatch()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Banknote className="size-4" />
                    {busyId === `payout:${selectedPartner.id}`
                      ? "Creating batch..."
                      : `Create payout batch (${formatCommissionMoney(selectedPartner.unbatched_balance, "PHP")})`}
                  </button>
                </GroupCard>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Global Commission Defaults & Payout Schedule Modal */}
      {scheduleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <CalendarClock className="size-5 shrink-0 text-primary" />
                <h2 className="font-display text-xl font-bold text-foreground">
                  Defaults &amp; payout schedule
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setScheduleModalOpen(false)}
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
                aria-label="Close modal"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  New partner commission defaults
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Default split (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={schedRate}
                      onChange={(e) => setSchedRate(e.target.value)}
                      className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Default duration
                    </label>
                    <select
                      value={schedDuration}
                      onChange={(e) => setSchedDuration(e.target.value as CommissionDuration)}
                      className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-semibold text-foreground"
                    >
                      {COMMISSION_DURATIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </GroupCard>

              <GroupCard className="space-y-3 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Payout schedule controls
                </h3>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Payout cadence
                  </label>
                  <select
                    value={schedCadence}
                    onChange={(e) => setSchedCadence(e.target.value as PayoutCadence)}
                    className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                  >
                    {PAYOUT_CADENCES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {schedCadence === "monthly" && (
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Day of month (1–31)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={schedDay}
                      onChange={(e) => setSchedDay(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
                    />
                  </div>
                )}

                {schedCadence === "semi_monthly" && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-muted-foreground">
                        First payout day
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={schedDay}
                        onChange={(e) => setSchedDay(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-muted-foreground">
                        Second payout day
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={schedSecondDay}
                        onChange={(e) => setSchedSecondDay(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
                      />
                    </div>
                  </div>
                )}

                {schedCadence === "weekly" && (
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Weekly payout day
                    </label>
                    <select
                      value={schedWeekday}
                      onChange={(e) => setSchedWeekday(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                    >
                      {PAYOUT_WEEKDAYS.map((d) => (
                        <option key={d.value} value={String(d.value)}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Minimum payout balance (₱)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="50"
                      value={schedMinPhp}
                      onChange={(e) => setSchedMinPhp(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Override next date (optional)
                    </label>
                    <input
                      type="date"
                      value={schedOverrideDate}
                      onChange={(e) => setSchedOverrideDate(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-medium text-foreground"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Partner-visible payout note (optional)
                  </label>
                  <input
                    value={schedNote}
                    onChange={(e) => setSchedNote(e.target.value)}
                    placeholder="e.g. Batches are settled via InstaPay / PESONet before 5 PM PHT"
                    className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                  />
                </div>

                <div className="rounded-xl bg-muted/40 px-3 py-2 text-xs text-muted-foreground tabular-nums">
                  Next payout:{" "}
                  <strong className="text-foreground">
                    {formatScheduleDateLabel(previewNextScheduleDate)}
                  </strong>
                </div>
              </GroupCard>

              <PrimaryButton type="submit" disabled={busyId === "schedule"}>
                {busyId === "schedule" ? "Saving..." : "Save defaults & payout schedule"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}

      {/* Payout Batch Settlement Modal */}
      {selectedPayout && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold text-foreground">
                  Update payout batch
                </h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {selectedPayout.partner_name} ·{" "}
                  {formatCommissionMoney(
                    Number(selectedPayout.amount ?? 0),
                    selectedPayout.currency ?? "PHP",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPayout(null)}
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
                aria-label="Close modal"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={handleUpdatePayoutBatch} className="space-y-3">
              {selectedPayout.bankDetails && (
                <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-xs tabular-nums">
                  <div className="font-semibold text-foreground">Destination bank details</div>
                  <div className="mt-1 font-mono text-muted-foreground">
                    {formatPartnerBankSummary(selectedPayout.bankDetails)}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">Batch status</label>
                <select
                  value={batchStatus}
                  onChange={(e) => setBatchStatus(e.target.value as PayoutStatus)}
                  className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                >
                  <option value="pending">Pending</option>
                  <option value="processing">Processing</option>
                  <option value="paid">Paid</option>
                  <option value="failed">Failed (releases commissions)</option>
                  <option value="cancelled">Cancelled (releases commissions)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">
                  Transfer reference / receipt ID
                </label>
                <input
                  value={batchReference}
                  onChange={(e) => setBatchReference(e.target.value)}
                  placeholder="e.g. INSTAPAY-20261215-001"
                  className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">
                  Payment rail / method
                </label>
                <input
                  value={batchMethod}
                  onChange={(e) => setBatchMethod(e.target.value)}
                  placeholder="GCash, Maya, BPI InstaPay..."
                  className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">Notes</label>
                <input
                  value={batchNotes}
                  onChange={(e) => setBatchNotes(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
                />
              </div>

              <PrimaryButton type="submit" disabled={busyId === `batch:${selectedPayout.id}`}>
                {busyId === `batch:${selectedPayout.id}` ? "Updating..." : "Save batch status"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
