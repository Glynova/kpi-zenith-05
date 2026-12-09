import { createFileRoute, Link, useSearch } from "@tanstack/react-router";
import { MailCheck } from "lucide-react";
import { toast } from "sonner";
import { BackHeader, PrimaryButton } from "@/components/shop-ui";

export const Route = createFileRoute("/check-email")({
  validateSearch: (search: Record<string, unknown>) => ({
    email: typeof search.email === "string" ? search.email : "",
  }),
  component: CheckEmailPage,
});

function CheckEmailPage() {
  const { email } = useSearch({ from: "/check-email" });

  return (
    <div className="min-h-dvh bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full max-w-[440px]">
        <BackHeader title="Check your email" backTo="/forgot-password" />

        <div className="rounded-[26px] bg-card p-6 text-center shadow-xs ring-1 ring-border sm:p-7">
          <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
            <MailCheck className="size-8" />
          </div>
          <h2 className="mt-5 break-words font-display text-xl font-bold text-foreground">
            {email ? (
              <>
                We sent a link to{" "}
                <span className="break-all text-primary dark:text-blue-400">{email}</span>
              </>
            ) : (
              "Check your inbox for your reset link"
            )}
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Tap the link inside that email to set a new password. If you do not see it, check spam.
          </p>

          <div className="mt-6 space-y-2.5">
            <a
              href="mailto:"
              className="inline-flex h-12.5 w-full items-center justify-center rounded-full bg-primary font-display text-[15px] font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              Open email app
            </a>
            <PrimaryButton
              variant="white"
              onClick={() => toast.success(`Reset link sent again to ${email}`)}
            >
              Resend link
            </PrimaryButton>
          </div>

          <div className="mt-5">
            <Link
              to="/reset-password"
              className="text-xs font-semibold text-primary hover:underline dark:text-blue-400"
            >
              Set a new password now
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
