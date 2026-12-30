import { createFileRoute, Link } from "@tanstack/react-router";

import { BackHeader, GroupCard } from "@/components/shop-ui";

export const Route = createFileRoute("/invite/$token")({
  component: InviteTokenRoute,
});

function InviteTokenRoute() {
  const { token } = Route.useParams();
  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader title="Team invitation" backTo="/" />
        <GroupCard className="space-y-3 p-6 text-center">
          <h1 className="font-display text-xl font-bold text-foreground">You&apos;re invited</h1>
          <p className="text-sm text-muted-foreground">
            Sign in or create an account to accept invitation token{" "}
            <span className="font-mono text-xs">{token.slice(0, 8)}...</span>
          </p>
          <Link
            to="/auth"
            search={{ mode: "signup" }}
            className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
          >
            Continue to sign up
          </Link>
        </GroupCard>
      </div>
    </div>
  );
}
