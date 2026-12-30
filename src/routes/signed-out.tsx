import { createFileRoute, Link } from "@tanstack/react-router";

import { BackHeader, GroupCard } from "@/components/shop-ui";

export const Route = createFileRoute("/signed-out")({
  component: SignedOutPage,
});

function SignedOutPage() {
  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader title="Signed out" backTo="/" />
        <GroupCard className="space-y-4 p-6 text-center">
          <h1 className="font-display text-xl font-bold text-foreground">You&apos;re signed out</h1>
          <p className="text-sm text-muted-foreground">
            Sign back in anytime to continue managing your shop.
          </p>
          <Link
            to="/auth"
            className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
          >
            Sign in again
          </Link>
        </GroupCard>
      </div>
    </div>
  );
}
