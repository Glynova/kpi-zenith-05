import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";

import { BackHeader, GroupCard } from "@/components/shop-ui";
import { normalizeCheckEmailSearch } from "@/lib/auth-flow-helpers";

export const Route = createFileRoute("/check-email")({
  validateSearch: (search: Record<string, unknown>) =>
    normalizeCheckEmailSearch(search, (v) => (v && v.trim() ? v.trim() : null)),
  component: CheckEmailPage,
});

function CheckEmailPage() {
  const { email, purpose } = Route.useSearch();
  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px] space-y-4">
        <BackHeader title="Check your email" backTo="/auth" />
        <GroupCard className="space-y-3 p-6 text-center">
          <div className="mx-auto grid size-12 place-items-center rounded-[10px] bg-secondary text-primary">
            <MailCheck className="size-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-foreground">
            {purpose === "reset" ? "Password reset link sent" : "Confirm your email"}
          </h1>
          <p className="text-sm text-muted-foreground">
            {email ? `We sent a link to ${email}.` : "We sent a link to your inbox."} Open it to
            continue.
          </p>
          <Link
            to="/auth"
            className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-[10px] border border-border bg-card px-4 text-sm font-semibold text-foreground transition hover:bg-muted/60"
          >
            Back to sign in
          </Link>
        </GroupCard>
      </div>
    </div>
  );
}
