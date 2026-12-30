import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, Handshake } from "lucide-react";
import { toast } from "sonner";

import {
  ActionBar,
  BackHeader,
  GroupCard,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { PortalErrorState } from "@/components/portal-states";
import { partnerReferralUrl } from "@/lib/affiliate";
import { resolveDaravenReferralOrigin } from "@/lib/affiliate-slug";
import {
  applyAsAffiliate,
  getMyAffiliateStatus,
  getPartnerDashboard,
} from "@/lib/affiliate.functions";
import { readConfiguredEnv } from "@/lib/env";
import { useShopStore } from "@/lib/shop-store";

export type PartnerDashboardData = Awaited<ReturnType<typeof getPartnerDashboard>>;

export function buildPartnerReferralUrl(
  partnerOrCode:
    | string
    | {
        referralSlug?: string | null;
        referral_slug?: string | null;
        referralCode?: string | null;
        referral_code?: string | null;
        displayName?: string | null;
        display_name?: string | null;
      },
) {
  const baseUrl = resolveDaravenReferralOrigin(
    readConfiguredEnv(import.meta.env.VITE_PUBLIC_APP_URL),
  );
  if (typeof partnerOrCode === "string") {
    return partnerReferralUrl(baseUrl, { referralCode: partnerOrCode });
  }
  return partnerReferralUrl(baseUrl, {
    referralSlug: partnerOrCode.referralSlug ?? partnerOrCode.referral_slug ?? null,
    referralCode: partnerOrCode.referralCode ?? partnerOrCode.referral_code ?? null,
    displayName: partnerOrCode.displayName ?? partnerOrCode.display_name ?? null,
  });
}

export function PartnerPortalView({
  title,
  subtitle,
  backTo = "/affiliate",
  headerRight,
  children,
}: {
  title: string;
  subtitle?: string;
  backTo?: string;
  headerRight?: (data: PartnerDashboardData) => ReactNode;
  children: (data: PartnerDashboardData, refUrl: string) => ReactNode;
}) {
  const queryClient = useQueryClient();
  const { state } = useShopStore();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const statusQuery = useQuery({
    queryKey: ["affiliate", "status"],
    queryFn: () => getMyAffiliateStatus(),
  });

  const isActivePartner = statusQuery.data?.partner?.status === "active";

  const dashboardQuery = useQuery({
    queryKey: ["affiliate", "dashboard"],
    queryFn: () => getPartnerDashboard(),
    enabled: isActivePartner,
  });

  if (statusQuery.isLoading || (isActivePartner && dashboardQuery.isLoading)) {
    return (
      <PageStage size="balanced">
        <BackHeader title={title} subtitle={subtitle} backTo={backTo} />
        <ShopLoadingState label="Loading partner portal..." />
      </PageStage>
    );
  }

  if (statusQuery.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title={title} subtitle={subtitle} backTo={backTo} />
        <PortalErrorState error={statusQuery.error} />
      </PageStage>
    );
  }

  const partner = statusQuery.data?.partner;
  const application = statusQuery.data?.application;

  if (!isActivePartner) {
    if (partner && partner.status !== "active") {
      return (
        <PageStage size="narrow">
          <BackHeader title={title} backTo="/more" />
          <GroupCard className="space-y-3 p-7 text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
              <Handshake className="size-7" />
            </div>
            <h2 className="font-display text-lg font-bold text-foreground">
              Partner account {partner.status}
            </h2>
          </GroupCard>
        </PageStage>
      );
    }

    if (application?.status === "pending") {
      return (
        <PageStage size="narrow">
          <BackHeader title="Partner program" backTo="/more" />
          <GroupCard className="space-y-4 p-7 text-center">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
              <Clock className="size-7" />
            </div>
            <div>
              <StatusPill tone="amber">Application under review</StatusPill>
              <h2 className="mt-3 font-display text-xl font-bold text-foreground">
                We received your application
              </h2>
            </div>
          </GroupCard>
        </PageStage>
      );
    }

    const defaultName = fullName || state.userName;
    const defaultEmail = email || state.userEmail;

    async function handleApply(e: React.FormEvent) {
      e.preventDefault();
      if (!defaultName.trim() || !defaultEmail.trim()) {
        toast.error("Please enter your full name and email.");
        return;
      }
      setSubmitting(true);
      try {
        await applyAsAffiliate({
          data: {
            fullName: defaultName.trim(),
            email: defaultEmail.trim(),
            company: company.trim() || undefined,
            website: website.trim() || undefined,
          },
        });
        await queryClient.invalidateQueries({ queryKey: ["affiliate"] });
        toast.success("Partner application submitted!");
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not submit application.");
      } finally {
        setSubmitting(false);
      }
    }

    return (
      <PageStage size="narrow">
        <BackHeader title="Partner program" backTo="/more" />
        <form onSubmit={handleApply} className="space-y-4">
          <GroupCard className="space-y-3.5 p-5">
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Full name</label>
              <input
                value={defaultName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                required
                className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm font-semibold text-foreground"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">Email</label>
              <input
                type="email"
                value={defaultEmail}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                required
                className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Company or group (optional)
              </label>
              <input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Agency, bookkeeping firm, or community"
                className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground">
                Website or social link (optional)
              </label>
              <input
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://"
                className="mt-1 h-11 w-full rounded-xl border border-border bg-input-bg px-3.5 text-sm text-foreground"
              />
            </div>
          </GroupCard>
          <ActionBar>
            <PrimaryButton inline type="submit" disabled={submitting}>
              {submitting ? "Submitting..." : "Apply as partner"}
            </PrimaryButton>
          </ActionBar>
        </form>
      </PageStage>
    );
  }

  if (dashboardQuery.isError || !dashboardQuery.data) {
    return (
      <PageStage size="balanced">
        <BackHeader title={title} subtitle={subtitle} backTo={backTo} />
        <PortalErrorState error={dashboardQuery.error} />
      </PageStage>
    );
  }

  const data = dashboardQuery.data;
  const refUrl = buildPartnerReferralUrl({
    referral_slug: data.partner.referral_slug ?? null,
    referral_code: String(data.partner.referral_code),
    display_name: data.partner.display_name ? String(data.partner.display_name) : null,
  });

  return (
    <PageStage size="balanced">
      <BackHeader
        title={title}
        subtitle={subtitle}
        backTo={backTo}
        right={headerRight ? headerRight(data) : undefined}
      />
      {children(data, refUrl)}
    </PageStage>
  );
}
