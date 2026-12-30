import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Megaphone, Pencil, Ticket, X } from "lucide-react";
import { toast } from "sonner";
import {
  BackHeader,
  FabPill,
  GroupCard,
  IconTile,
  InlineAddButton,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import {
  adminPromoCodes,
  setPromoCodeActive,
  setPromoCodeBanner,
  upsertPromoCode,
} from "@/lib/platform-admin.functions";
import { ALL_ACCESS_SLUGS, ALL_ACCESS_TERMS, type AllAccessSlug } from "@/lib/billing";
import { PROMO_DURATIONS, type PromoDuration } from "@/lib/affiliate";
import { selectPublicHeaderPromo } from "@/lib/promo-banner";
import { useAdminSession } from "@/lib/use-admin-session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/promo-codes")({
  component: AdminPromoCodesPage,
});

type AdminPromoRow = {
  id: string;
  code: string;
  description?: string | null;
  discount_type: "percentage" | "fixed";
  discount_value: number;
  duration: PromoDuration;
  applicable_plans?: string[] | null;
  min_amount?: number | null;
  starts_at?: string | null;
  ends_at?: string | null;
  max_redemptions?: number | null;
  max_per_business?: number | null;
  redemption_count?: number | null;
  active: boolean;
  show_in_banner?: boolean | null;
  affiliate_partner_id?: string | null;
  created_at?: string | null;
};

type PartnerOption = {
  id: string;
  display_name: string;
  referral_code: string;
  status?: string | null;
};

function toDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function summarizeTermScope(plans: string[] | null | undefined): string {
  const list = Array.isArray(plans) ? plans.filter(Boolean) : [];
  if (list.length === 0) return "All terms";
  const allMatch = ALL_ACCESS_SLUGS.every((slug) => list.includes(slug));
  if (allMatch) return "All terms";
  const isLegacyOnly =
    list.some((p) => p === "pro" || p === "business") &&
    !list.some((p) => p.startsWith("all_access_"));
  if (isLegacyOnly) return "All terms";
  const labels = list
    .map((slug) => ALL_ACCESS_TERMS.find((t) => t.slug === slug)?.shortLabel ?? slug)
    .filter(Boolean);
  return labels.join(", ");
}

function AdminPromoCodesPage() {
  const queryClient = useQueryClient();
  const { capabilities } = useAdminSession();
  const canManagePromos = capabilities.canManagePromos;
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [description, setDescription] = useState("");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">("percentage");
  const [discountValue, setDiscountValue] = useState("");
  const [duration, setDuration] = useState<PromoDuration>("first_payment");
  const [maxRedemptions, setMaxRedemptions] = useState("");
  const [maxPerBusiness, setMaxPerBusiness] = useState("1");
  const [minAmount, setMinAmount] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [applicablePlans, setApplicablePlans] = useState<AllAccessSlug[]>([...ALL_ACCESS_SLUGS]);
  const [affiliatePartnerId, setAffiliatePartnerId] = useState("");
  const [active, setActive] = useState(true);
  const [showInBanner, setShowInBanner] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [togglingBannerId, setTogglingBannerId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["admin", "promo-codes"],
    queryFn: () => adminPromoCodes(),
  });

  const rawCodes = query.data?.codes;
  const codes = useMemo(() => (rawCodes ?? []) as AdminPromoRow[], [rawCodes]);
  const rawRedemptions = query.data?.redemptions;
  const rawPartners = query.data?.partners;

  const usesByPromo = useMemo(() => {
    const redemptions = (rawRedemptions ?? []) as Array<{ promo_code_id: string }>;
    const map = new Map<string, number>();
    for (const r of redemptions) {
      map.set(r.promo_code_id, (map.get(r.promo_code_id) ?? 0) + 1);
    }
    return map;
  }, [rawRedemptions]);

  const partners = useMemo(() => (rawPartners ?? []) as PartnerOption[], [rawPartners]);

  const partnerById = useMemo(() => {
    const map = new Map<string, PartnerOption>();
    for (const p of partners) map.set(p.id, p);
    return map;
  }, [partners]);

  const activeBannerCode = useMemo(() => selectPublicHeaderPromo(codes)?.code ?? null, [codes]);

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Promo codes" backTo="/admin" />
        <ShopLoadingState label="Loading promo codes..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Promo codes" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  function openCreateModal() {
    setEditingId(null);
    setCode("");
    setDescription("");
    setDiscountType("percentage");
    setDiscountValue("");
    setDuration("first_payment");
    setMaxRedemptions("");
    setMaxPerBusiness("1");
    setMinAmount("");
    setStartsAt("");
    setEndsAt("");
    setApplicablePlans([...ALL_ACCESS_SLUGS]);
    setAffiliatePartnerId("");
    setActive(true);
    setShowInBanner(false);
    setModalOpen(true);
  }

  function openEditModal(promo: AdminPromoRow) {
    const existingPlans = (promo.applicable_plans ?? []).filter((slug): slug is AllAccessSlug =>
      ALL_ACCESS_SLUGS.includes(slug as AllAccessSlug),
    );
    setEditingId(promo.id);
    setCode(promo.code);
    setDescription(promo.description ?? "");
    setDiscountType(promo.discount_type);
    setDiscountValue(String(promo.discount_value));
    setDuration(promo.duration ?? "first_payment");
    setMaxRedemptions(promo.max_redemptions != null ? String(promo.max_redemptions) : "");
    setMaxPerBusiness(promo.max_per_business != null ? String(promo.max_per_business) : "");
    setMinAmount(promo.min_amount != null ? String(promo.min_amount) : "");
    setStartsAt(toDateTimeLocal(promo.starts_at));
    setEndsAt(toDateTimeLocal(promo.ends_at));
    setApplicablePlans(existingPlans.length > 0 ? existingPlans : [...ALL_ACCESS_SLUGS]);
    setAffiliatePartnerId(promo.affiliate_partner_id ?? "");
    setActive(promo.active);
    setShowInBanner(Boolean(promo.show_in_banner));
    setModalOpen(true);
  }

  function toggleTerm(slug: AllAccessSlug) {
    setApplicablePlans((prev) =>
      prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug],
    );
  }

  async function handleSaveCode(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = code.trim().toUpperCase();
    const val = Number(discountValue);
    if (trimmed.length < 3) {
      toast.error("Promo code must be at least 3 characters.");
      return;
    }
    if (!Number.isFinite(val) || val <= 0) {
      toast.error("Enter a valid discount amount.");
      return;
    }
    if (discountType === "percentage" && val > 100) {
      toast.error("Percentage discount cannot exceed 100%.");
      return;
    }
    if (applicablePlans.length === 0) {
      toast.error("Select at least one All-Access billing term.");
      return;
    }

    const parsedMaxTotal = maxRedemptions.trim() ? Number(maxRedemptions) : null;
    if (parsedMaxTotal !== null && (!Number.isInteger(parsedMaxTotal) || parsedMaxTotal < 1)) {
      toast.error("Total redemptions limit must be a whole number of at least 1.");
      return;
    }

    const parsedMaxPerBiz = maxPerBusiness.trim() ? Number(maxPerBusiness) : null;
    if (parsedMaxPerBiz !== null && (!Number.isInteger(parsedMaxPerBiz) || parsedMaxPerBiz < 1)) {
      toast.error("Per-business limit must be a whole number of at least 1.");
      return;
    }

    const parsedMinAmount = minAmount.trim() ? Number(minAmount) : null;
    if (parsedMinAmount !== null && (!Number.isFinite(parsedMinAmount) || parsedMinAmount < 0)) {
      toast.error("Minimum order amount must be 0 or higher.");
      return;
    }

    const parsedStarts = startsAt.trim() ? new Date(startsAt).toISOString() : null;
    const parsedEnds = endsAt.trim() ? new Date(endsAt).toISOString() : null;
    if (parsedStarts && parsedEnds && new Date(parsedEnds) < new Date(parsedStarts)) {
      toast.error("End date must be on or after start date.");
      return;
    }

    const plansPayload =
      applicablePlans.length === ALL_ACCESS_SLUGS.length ? [...ALL_ACCESS_SLUGS] : applicablePlans;

    setSaving(true);
    try {
      await upsertPromoCode({
        data: {
          ...(editingId ? { id: editingId } : {}),
          code: trimmed,
          description: description.trim() || undefined,
          discountType,
          discountValue: val,
          duration,
          applicablePlans: plansPayload,
          minAmount: parsedMinAmount,
          startsAt: parsedStarts,
          endsAt: parsedEnds,
          maxRedemptions: parsedMaxTotal,
          maxPerBusiness: parsedMaxPerBiz,
          active,
          showInBanner,
          affiliatePartnerId: affiliatePartnerId || null,
        },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin"] }),
        queryClient.invalidateQueries({ queryKey: ["public-header-promo"] }),
      ]);
      toast.success(editingId ? `Updated promo code ${trimmed}` : `Created promo code ${trimmed}`);
      setModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save promo code.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(promo: AdminPromoRow) {
    setTogglingId(promo.id);
    try {
      await setPromoCodeActive({ data: { id: promo.id, active: !promo.active } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin"] }),
        queryClient.invalidateQueries({ queryKey: ["public-header-promo"] }),
      ]);
      toast.success(`${promo.code} ${promo.active ? "paused" : "activated"}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update code.");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleToggleBanner(promo: AdminPromoRow) {
    const nextValue = !promo.show_in_banner;
    setTogglingBannerId(promo.id);
    try {
      await setPromoCodeBanner({ data: { id: promo.id, showInBanner: nextValue } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin"] }),
        queryClient.invalidateQueries({ queryKey: ["public-header-promo"] }),
      ]);
      toast.success(
        nextValue
          ? `${promo.code} is now shown in the header banner`
          : `${promo.code} removed from the header banner`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update banner setting.");
    } finally {
      setTogglingBannerId(null);
    }
  }

  const allTermsSelected = applicablePlans.length === ALL_ACCESS_SLUGS.length;

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Promo codes"
        subtitle={`${codes.length} code${codes.length === 1 ? "" : "s"} · Active public promos appear in the website banner automatically`}
        backTo="/admin"
        right={
          canManagePromos ? (
            <InlineAddButton label="New promo" onClick={openCreateModal} />
          ) : undefined
        }
      />

      {codes.length === 0 ? (
        <PortalGuidanceCard
          icon={Ticket}
          title="No promo codes yet"
          actionLabel={canManagePromos ? "Create first promo" : undefined}
          onAction={canManagePromos ? openCreateModal : undefined}
        />
      ) : (
        <GroupCard>
          {codes.map((c) => {
            const uses = Math.max(Number(c.redemption_count ?? 0), usesByPromo.get(c.id) ?? 0);
            const discountSummary =
              c.discount_type === "percentage"
                ? `${c.discount_value}% off`
                : `₱${Number(c.discount_value).toLocaleString("en-PH")} off`;
            const capSummary =
              c.max_redemptions != null ? `${uses} / ${c.max_redemptions} used` : `${uses} used`;
            const perBizSummary =
              c.max_per_business != null ? `${c.max_per_business}/shop` : "Unlimited/shop";
            const partner = c.affiliate_partner_id ? partnerById.get(c.affiliate_partner_id) : null;
            const dateRange =
              c.starts_at || c.ends_at
                ? `${c.starts_at ? formatShortDate(c.starts_at) : "Now"} -> ${c.ends_at ? formatShortDate(c.ends_at) : "No expiry"}`
                : null;
            const minSummary =
              c.min_amount != null && Number(c.min_amount) > 0
                ? `Min ₱${Number(c.min_amount).toLocaleString("en-PH")}`
                : null;
            const details = [
              discountSummary,
              capSummary,
              perBizSummary,
              summarizeTermScope(c.applicable_plans),
              partner ? `Partner: ${partner.display_name}` : null,
              minSummary,
              dateRange,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3.5 last:border-b-0"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <IconTile tone={c.active ? "blue" : "slate"}>
                    <Ticket className="size-5" />
                  </IconTile>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-extrabold tracking-tight text-foreground">
                        {c.code}
                      </span>
                      {c.description && (
                        <span className="truncate text-xs text-muted-foreground">
                          · {c.description}
                        </span>
                      )}
                    </div>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground tabular-nums">
                      {details}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {canManagePromos ? (
                    <>
                      <button
                        type="button"
                        disabled={togglingBannerId === c.id}
                        onClick={() => handleToggleBanner(c)}
                        className={cn(
                          "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50",
                          c.show_in_banner
                            ? "border-amber-400/60 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : !c.show_in_banner && activeBannerCode === c.code.trim().toUpperCase()
                              ? "border-sky-400/50 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                              : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
                        )}
                        title={
                          c.show_in_banner
                            ? "Unpin from website header banner (auto-selects newest active public promo)"
                            : "Pin this promo to override the automatic active banner promo"
                        }
                      >
                        <Megaphone className="size-3.5" />
                        {c.show_in_banner
                          ? "Pinned in banner"
                          : activeBannerCode === c.code.trim().toUpperCase()
                            ? "Auto in banner"
                            : "Pin to banner"}
                      </button>
                      <button
                        type="button"
                        disabled={togglingId === c.id}
                        onClick={() => handleToggleActive(c)}
                        className="shrink-0 whitespace-nowrap rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
                        title={c.active ? "Pause promo code" : "Activate promo code"}
                      >
                        <StatusPill tone={c.active ? "green" : "slate"}>
                          {c.active ? "Active" : "Paused"}
                        </StatusPill>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted"
                      >
                        <Pencil className="size-3.5" />
                        Edit
                      </button>
                    </>
                  ) : (
                    <>
                      {c.show_in_banner ? (
                        <StatusPill tone="amber">Pinned in banner</StatusPill>
                      ) : activeBannerCode === c.code.trim().toUpperCase() ? (
                        <StatusPill tone="blue">Auto in banner</StatusPill>
                      ) : null}
                      <StatusPill tone={c.active ? "green" : "slate"}>
                        {c.active ? "Active" : "Paused"}
                      </StatusPill>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </GroupCard>
      )}

      {canManagePromos && <FabPill label="New promo" onClick={openCreateModal} />}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border/80 bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="font-display text-xl font-bold text-foreground">
                {editingId ? "Edit promo code" : "New promo code"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-lg"
                aria-label="Close modal"
              >
                <X className="size-5 sm:size-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCode} className="space-y-4">
              <GroupCard className="space-y-3 p-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Promo code</label>
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. LAUNCH20"
                    className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold uppercase text-foreground"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Description</label>
                  <input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional note"
                    className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Discount type
                    </label>
                    <select
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value as "percentage" | "fixed")}
                      className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed">Fixed amount (₱)</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      {discountType === "percentage" ? "Percent off (%)" : "Discount amount (₱)"}
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      max={discountType === "percentage" ? "100" : undefined}
                      step="0.01"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      placeholder={discountType === "percentage" ? "20" : "500"}
                      className="h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-bold tabular-nums text-foreground"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-muted-foreground">Duration</label>
                  <select
                    value={duration}
                    onChange={(e) => setDuration(e.target.value as PromoDuration)}
                    className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                  >
                    {PROMO_DURATIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </GroupCard>

              <GroupCard className="space-y-3 p-4">
                <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                  Limits &amp; Schedule
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">Total cap</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={maxRedemptions}
                      onChange={(e) => setMaxRedemptions(e.target.value)}
                      placeholder="Unlimited"
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Per-shop limit
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={maxPerBusiness}
                      onChange={(e) => setMaxPerBusiness(e.target.value)}
                      placeholder="Unlimited"
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">
                      Min subtotal (₱)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={minAmount}
                      onChange={(e) => setMinAmount(e.target.value)}
                      placeholder="None"
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">Starts at</label>
                    <input
                      type="datetime-local"
                      value={startsAt}
                      onChange={(e) => setStartsAt(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-medium text-foreground"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground">Ends at</label>
                    <input
                      type="datetime-local"
                      value={endsAt}
                      onChange={(e) => setEndsAt(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs font-medium text-foreground"
                    />
                  </div>
                </div>
              </GroupCard>

              <GroupCard className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                    Eligible All-Access terms
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setApplicablePlans(allTermsSelected ? [] : [...ALL_ACCESS_SLUGS])
                    }
                    className="shrink-0 whitespace-nowrap text-xs font-semibold text-primary hover:underline"
                  >
                    {allTermsSelected ? "Clear all" : "Select all"}
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                  {ALL_ACCESS_TERMS.map((term) => {
                    const selected = applicablePlans.includes(term.slug);
                    return (
                      <button
                        key={term.slug}
                        type="button"
                        onClick={() => toggleTerm(term.slug)}
                        className={cn(
                          "min-h-11 rounded-xl border px-1.5 text-xs font-bold whitespace-nowrap transition sm:min-h-9",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-input-bg text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {term.shortLabel}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1 pt-1">
                  <label className="text-xs font-semibold text-muted-foreground">
                    Affiliate partner
                  </label>
                  <select
                    value={affiliatePartnerId}
                    onChange={(e) => setAffiliatePartnerId(e.target.value)}
                    className="h-11 w-full rounded-xl border border-border bg-input-bg px-3 text-sm font-medium text-foreground"
                  >
                    <option value="">No affiliate partner linked</option>
                    {partners.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.display_name} ({p.referral_code})
                        {p.status && p.status !== "active" ? ` · ${p.status}` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border/80 bg-input-bg px-3.5 py-2.5 text-sm font-semibold text-foreground">
                  <span>Promo code active</span>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) => setActive(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-border/80 bg-input-bg px-3.5 py-2.5 text-sm font-semibold text-foreground">
                  <span className="flex items-center gap-2">
                    <Megaphone className="size-4 text-amber-600 dark:text-amber-400" />
                    Pin to header banner (overrides auto-active)
                  </span>
                  <input
                    type="checkbox"
                    checked={showInBanner}
                    onChange={(e) => setShowInBanner(e.target.checked)}
                    className="size-4 accent-primary"
                  />
                </label>
              </GroupCard>

              <PrimaryButton type="submit" disabled={saving}>
                {saving ? "Saving..." : editingId ? "Save changes" : "Create promo code"}
              </PrimaryButton>
            </form>
          </div>
        </div>
      )}
    </PageStage>
  );
}
