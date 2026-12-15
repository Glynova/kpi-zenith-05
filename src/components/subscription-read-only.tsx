import { Link } from "@tanstack/react-router";
import { ArrowRight, Lock } from "lucide-react";

import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

/**
 * Persistent top-of-shell hairline banner shown across non-Billing workspace views
 * whenever the active business subscription or trial has expired.
 */
export function ExpiredSubscriptionBanner({ className }: { className?: string }) {
  const { isReadOnly, headline, detail } = useWorkspaceWriteAccess();
  if (!isReadOnly) return null;

  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-50/85 px-4 py-3 text-amber-950 dark:border-amber-400/35 dark:bg-amber-500/12 dark:text-amber-100",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
        <Lock className="mt-0.5 size-4 shrink-0 text-amber-700 sm:mt-0 dark:text-amber-400" />
        <div className="min-w-0">
          <span className="block text-sm font-bold leading-snug">{headline}</span>
          <span className="block text-xs font-medium leading-snug opacity-90">{detail}</span>
        </div>
      </div>
      <Link
        to="/billing"
        className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-950 px-3.5 text-xs font-bold text-white transition hover:opacity-90 dark:bg-amber-400 dark:text-slate-950"
      >
        Renew in Billing
        <ArrowRight className="size-3.5" />
      </Link>
    </div>
  );
}

/**
 * Compact inline prompt placed beside disabled edit/create/checkout controls when
 * the subscription is expired.
 */
export function ReadOnlyUpgradeNotice({
  actionLabel = "make changes or record transactions",
  className,
}: {
  actionLabel?: string;
  className?: string;
}) {
  const { isReadOnly } = useWorkspaceWriteAccess();
  if (!isReadOnly) return null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-amber-500/35 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2 font-semibold">
        <Lock className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
        <span>View-only mode — renew your subscription to {actionLabel}.</span>
      </span>
      <Link
        to="/billing"
        className="shrink-0 font-bold text-primary underline underline-offset-2 hover:opacity-85 dark:text-amber-300"
      >
        Renew in Billing
      </Link>
    </div>
  );
}
