import { createFileRoute } from "@tanstack/react-router";

import { PartnerInviteLandingCard } from "@/components/partner-invite-landing";

export const Route = createFileRoute("/r/$code")({
  component: ReferralCodeRoute,
});

function ReferralCodeRoute() {
  const { code } = Route.useParams();
  return <PartnerInviteLandingCard referralCode={code} />;
}
