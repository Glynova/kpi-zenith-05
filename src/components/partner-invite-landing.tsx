import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";

import { BackHeader, PrimaryButton } from "@/components/shop-ui";
import { recordReferralClick } from "@/lib/affiliate.functions";
import { getOrCreateReferralVisitorToken, storeReferralCode } from "@/lib/referral-storage";

export function PartnerInviteLandingCard({
  partnerName,
  referralCode,
  referralSlug,
}: {
  partnerName?: string | null;
  referralCode: string;
  referralSlug?: string | null;
}) {
  const navigate = useNavigate();

  useEffect(() => {
    storeReferralCode(referralCode);
    void recordReferralClick({
      data: {
        code: referralCode,
        landingPath: window.location.pathname,
        referrer: document.referrer || undefined,
        visitorToken: getOrCreateReferralVisitorToken(),
      },
    }).catch(() => {});
  }, [referralCode]);

  const cleanPartner = partnerName?.trim();

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[460px] space-y-5">
        <BackHeader title="Partner invite" backTo="/" />

        <div className="shop-navy-card p-6 text-center sm:p-7">
          <div className="mx-auto grid size-14 place-items-center rounded-[12px] bg-gold text-gold-foreground">
            <Sparkles className="size-7" />
          </div>
          <h2 className="shop-title-fluid mt-4 font-display font-bold text-white">
            {cleanPartner
              ? `Start your shop with ${cleanPartner}`
              : "Start your shop with a friend\u2019s link"}
          </h2>
          <span className="shop-body-fluid mt-2 block text-white/75">
            14-day free trial · Sales, stock, cash &amp; receipts from your phone
          </span>
          <p className="mt-4 font-mono text-xs font-semibold tracking-wide text-amber-300">
            {referralSlug ? `@${referralSlug}` : `Code: ${referralCode.toUpperCase()}`}
          </p>
        </div>

        <PrimaryButton
          onClick={() => navigate({ to: "/auth", search: { mode: "signup", ref: referralCode } })}
        >
          Continue to sign up
        </PrimaryButton>
      </div>
    </div>
  );
}
