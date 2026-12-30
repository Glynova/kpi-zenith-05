import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";

export const Route = createFileRoute("/signed-out")({
  component: SignedOutPage,
});

function SignedOutPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-dvh bg-background px-5 py-8 sm:flex sm:flex-col sm:justify-center">
      <div className="mx-auto w-full max-w-[440px] space-y-5">
        <BackHeader title="Signed out" backTo="/" />
        <GroupCard className="p-6 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-xl bg-muted text-muted-foreground">
            <LogOut className="size-6" />
          </div>
          <h2 className="mt-4 font-display text-xl font-bold text-foreground">
            You&apos;ve been signed out
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Your session has ended safely. Sign back in anytime to continue running your shop.
          </p>
          <div className="mt-6 space-y-2.5">
            <PrimaryButton onClick={() => navigate({ to: "/auth", search: { mode: "signin" } })}>
              Sign in again
            </PrimaryButton>
            <PrimaryButton variant="secondary" onClick={() => navigate({ to: "/" })}>
              Go to home
            </PrimaryButton>
          </div>
        </GroupCard>
      </div>
    </div>
  );
}
