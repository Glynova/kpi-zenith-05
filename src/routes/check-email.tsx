import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";

import { BackHeader, GroupCard, PrimaryButton } from "@/components/shop-ui";

type CheckEmailSearch = {
  email?: string;
  purpose?: string;
};

export const Route = createFileRoute("/check-email")({
  validateSearch: (search: Record<string, unknown>): CheckEmailSearch => ({
    email: typeof search.email === "string" ? search.email : undefined,
    purpose: typeof search.purpose === "string" ? search.purpose : undefined,
  }),
  component: CheckEmailPage,
});

function CheckEmailPage() {
  const navigate = useNavigate();
  const { email, purpose } = useSearch({ from: "/check-email" });

  return (
    <div className="min-h-dvh bg-background px-5 py-8 sm:flex sm:flex-col sm:justify-center">
      <div className="mx-auto w-full max-w-[440px] space-y-5">
        <BackHeader title="Check your email" backTo="/auth" />
        <GroupCard className="p-6 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-xl bg-primary/10 text-primary">
            <MailCheck className="size-7" />
          </div>
          <h2 className="mt-4 font-display text-xl font-bold text-foreground">
            {purpose === "reset" ? "Reset link sent" : "Confirm your email"}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            We sent a link to{" "}
            <span className="font-semibold text-foreground">{email ?? "your email address"}</span>.
            Open it to continue.
          </p>
          <div className="mt-6">
            <PrimaryButton onClick={() => navigate({ to: "/auth", search: { mode: "signin" } })}>
              Back to sign in
            </PrimaryButton>
          </div>
        </GroupCard>
      </div>
    </div>
  );
}
