import { Link } from "@tanstack/react-router";
import { AlertTriangle, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useBusiness } from "@/lib/business-context";
import { STATUS_LABEL } from "@/lib/billing";
import { canAccessRoute } from "@/lib/permissions";
import { useSubscription } from "@/lib/use-subscription";

/** Thin status strip shown above every page when billing needs attention. */
export function SubscriptionBanner() {
  const { loading, isTrialing, trialDaysLeft, trialExpired, pastDue, readOnly, status } =
    useSubscription();

  if (loading) return null;

  if (readOnly) {
    return (
      <Strip tone="destructive" icon={<AlertTriangle className="size-4" />}>
        Your workspace is {STATUS_LABEL[status].toLowerCase()} — new transactions are paused. All
        data is safe and readable.
      </Strip>
    );
  }

  if (pastDue) {
    return (
      <Strip tone="destructive" icon={<AlertTriangle className="size-4" />}>
        Your last payment failed. Update billing to avoid interrupting All-Access tools.
      </Strip>
    );
  }

  if (trialExpired) {
    return (
      <Strip tone="default" icon={<Sparkles className="size-4" />}>
        Your 14-day All-Access trial has ended. Activate All-Access to resume advanced features —
        your data remains safe.
      </Strip>
    );
  }

  if (isTrialing && (trialDaysLeft ?? 99) <= 7) {
    return (
      <Strip tone="default" icon={<Sparkles className="size-4" />}>
        {trialDaysLeft} day{trialDaysLeft === 1 ? "" : "s"} left on your All-Access trial.
      </Strip>
    );
  }

  return null;
}

function Strip({
  tone,
  icon,
  children,
}: {
  tone: "default" | "destructive";
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  const { role } = useBusiness();
  const canOpenBilling = canAccessRoute(role, "/billing");
  const styles =
    tone === "destructive"
      ? "border-destructive/40 bg-destructive/10"
      : "border-primary/40 bg-primary/10";
  return (
    <div
      className={`flex flex-wrap items-center gap-2 border-b px-4 py-2 text-sm sm:px-6 lg:px-8 ${styles}`}
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
      {canOpenBilling && (
        <Button asChild size="sm" variant="outline">
          <Link to="/billing">Manage billing</Link>
        </Button>
      )}
    </div>
  );
}
