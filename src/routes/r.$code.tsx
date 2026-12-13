import { useEffect } from "react";
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";

import { BackHeader, PrimaryButton, StatusPill } from "@/components/shop-ui";
import { recordReferralClick } from "@/lib/affiliate.functions";
import { storeReferralCode } from "@/lib/referral-storage";

export const Route = createFileRoute("/r/$code")({
  component: ReferralLandingPage,
});

function ReferralLandingPage() {
  const { code } = useParams({ from: "/r/$code" });
  const navigate = useNavigate();

  useEffect(() => {
    storeReferralCode(code);
    void recordReferralClick({
      data: {
        code,
        landingPath: window.location.pathname,
        referrer: document.referrer || undefined,
      },
    }).catch(() => {});
  }, [code]);

  return (
    <div className="public-jakarta min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[460px] space-y-5">
        <BackHeader title="Partner invite" backTo="/" />

        <div className="shop-navy-card p-6 text-center sm:p-7">
          <div className="mx-auto grid size-14 place-items-center rounded-[12px] bg-gold text-gold-foreground">
            <Sparkles className="size-7" />
          </div>
          <h2 className="shop-title-fluid mt-4 font-display font-bold text-white">
            Start your shop with a friend&apos;s link
          </h2>
          <span className="shop-body-fluid mt-2 block text-white/75">
            14-day free trial · Sales, stock, cash &amp; receipts from your phone
          </span>
          <div className="mt-4">
            <StatusPill tone="amber">Code: {code.toUpperCase()}</StatusPill>
          </div>
        </div>

        <PrimaryButton onClick={() => navigate({ to: "/auth", search: { mode: "signup" } })}>
          Continue to sign up
        </PrimaryButton>
      </div>
    </div>
  );
}
