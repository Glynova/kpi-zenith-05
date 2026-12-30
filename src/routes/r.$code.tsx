import { createFileRoute, useParams } from "@tanstack/react-router";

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
  component: ReferralLandingPage,
});

function ReferralLandingPage() {
  const { code } = useParams({ from: "/r/$code" });
  const result = Route.useLoaderData();

  return (
    <PartnerInviteLandingCard
      partnerName={result.found ? result.partnerName : null}
      referralCode={result.found ? result.referralCode : code}
      referralSlug={result.found ? result.referralSlug : null}
    />
  );
}
