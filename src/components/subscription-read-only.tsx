import { Link } from "@tanstack/react-router";
import { ArrowRight, Lock } from "lucide-react";

import { useBusiness } from "@/lib/business-context";
import { canAccessRoute } from "@/lib/permissions";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

/**
 * Persistent top-of-shell hairline banner shown across non-Billing workspace views
 * whenever the active business subscription or trial has expired.
 */
export function ExpiredSubscriptionBanner({ className }: { className?: string }) {
  const { isReadOnly, headline } = useWorkspaceWriteAccess();
  const { role } = useBusiness();
  if (!isReadOnly) return null;
  const canOpenBilling = canAccessRoute(role, "/billing");

  return (
    <div
      role="status"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-50/85 px-4 py-2.5 text-amber-950 dark:border-amber-400/35 dark:bg-amber-500/12 dark:text-amber-100",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <Lock className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />
        <span className="truncate text-sm font-bold leading-snug">{headline}</span>
      </div>
      {canOpenBilling ? (
        <Link
          to="/billing"
          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-950 px-3.5 text-xs font-bold text-white transition hover:opacity-90 dark:bg-amber-400 dark:text-slate-950"
        >
          Renew in Billing
          <ArrowRight className="size-3.5" />
        </Link>
      ) : (
        <span className="shrink-0 text-xs font-semibold text-amber-800 dark:text-amber-200">
          Ask shop owner or manager to renew
        </span>
      )}
    </div>
  );
}

/**
 * Compact inline prompt placed beside disabled edit/create/checkout controls when
 * the subscription is expired.
 */
export function ReadOnlyUpgradeNotice({
  actionLabel: _actionLabel,
  className,
}: {
  actionLabel?: string;
  className?: string;
}) {
  const { isReadOnly } = useWorkspaceWriteAccess();
  const { role } = useBusiness();
  if (!isReadOnly) return null;
  const canOpenBilling = canAccessRoute(role, "/billing");

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-amber-500/35 bg-amber-50/75 px-3.5 py-2 text-xs text-amber-950 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-100",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2 font-semibold">
        <Lock className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
        <span>View-only mode</span>
      </span>
      {canOpenBilling ? (
        <Link
          to="/billing"
          className="shrink-0 font-bold text-primary underline underline-offset-2 hover:opacity-85 dark:text-amber-300"
        >
          Renew in Billing
        </Link>
      ) : (
        <span className="shrink-0 font-semibold text-amber-800 dark:text-amber-200">
          Ask owner to renew
        </span>
      )}
    </div>
  );
}
