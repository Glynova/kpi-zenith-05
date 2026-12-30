import { useEffect } from "react";
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";
import { isInviteToken, PENDING_INVITE_KEY } from "@/lib/invite-links";

export const Route = createFileRoute("/invite/$token")({
  component: TeamInviteLandingPage,
});

function TeamInviteLandingPage() {
  const { token } = useParams({ from: "/invite/$token" });
  const navigate = useNavigate();
  const validToken = isInviteToken(token);

  useEffect(() => {
    if (typeof window === "undefined" || !validToken) return;
    try {
      window.localStorage.setItem(PENDING_INVITE_KEY, token);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  }, [token, validToken]);

  return (
    <div className="min-h-dvh bg-background px-5 py-8 sm:flex sm:flex-col sm:justify-center">
      <div className="mx-auto w-full max-w-[440px] space-y-5">
        <BackHeader title="Team invite" backTo="/" />
        <GroupCard className="p-6 text-center">
          <h2 className="font-display text-xl font-bold text-foreground">
            {validToken ? "You're invited to join a Daraven workspace" : "Invite link unavailable"}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            {validToken
              ? "Sign in or create your account to accept this team invitation."
              : "This invitation token appears invalid or incomplete. Ask your shop owner for a fresh link."}
          </p>
          <div className="mt-5 space-y-2.5">
            {validToken ? (
              <>
                <PrimaryButton
                  onClick={() => navigate({ to: "/auth", search: { mode: "signup" } })}
                >
                  Create account
                </PrimaryButton>
                <PrimaryButton
                  variant="secondary"
                  onClick={() => navigate({ to: "/auth", search: { mode: "signin" } })}
                >
                  Sign in instead
                </PrimaryButton>
              </>
            ) : (
              <PrimaryButton onClick={() => navigate({ to: "/" })}>Back to home</PrimaryButton>
            )}
          </div>
        </GroupCard>
      </div>
    </div>
  );
}
