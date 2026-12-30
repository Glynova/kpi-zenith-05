import { createFileRoute } from "@tanstack/react-router";

import { NotFoundView } from "@/components/not-found-view";
import { PartnerInviteLandingCard } from "@/components/partner-invite-landing";
import { resolvePublicPartnerReferral } from "@/lib/affiliate.functions";

export const Route = createFileRoute("/r/$code")({
  loader: ({ params }) =>
    resolvePublicPartnerReferral({
      data: {
        slugOrCode: params.code,
        isRootPath: false,
      },
    }),
  component: ReferralCodeLandingPage,
});

function ReferralCodeLandingPage() {
  const result = Route.useLoaderData();
  if (!result.found) {
    return <NotFoundView />;
  }

  return (
    <PartnerInviteLandingCard
      partnerName={result.partnerName}
      referralCode={result.referralCode}
      referralSlug={result.referralSlug}
    />
  );
}
