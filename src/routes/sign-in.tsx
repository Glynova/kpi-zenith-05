import { createFileRoute, redirect } from "@tanstack/react-router";

import { buildAuthRedirectSearch } from "@/lib/auth-flow-helpers";
import { isAllAccessSlug } from "@/lib/billing";
import { sanitizeReferralHint } from "@/lib/referral-storage";

export const Route = createFileRoute("/sign-in")({
  beforeLoad: ({ search }) => {
    throw redirect({
      to: "/auth",
      search: buildAuthRedirectSearch(search as Record<string, unknown>, "signin", {
        isValidPlan: isAllAccessSlug,
        sanitizeRef: sanitizeReferralHint,
      }),
      replace: true,
    });
  },
});
