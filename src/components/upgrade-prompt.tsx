import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Lock, Sparkles, ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { FEATURE_LABEL, type FeatureKey } from "@/lib/billing";
import { useSubscription } from "@/lib/use-subscription";

export function UpgradePrompt({
  feature,
  plan = "All-Access",
  description,
}: {
  feature: FeatureKey;
  plan?: string;
  description?: string;
}) {
  const label = FEATURE_LABEL[feature] ?? feature;
  return (
    <Card className="mx-auto max-w-lg border border-border/80 text-center">
      <CardContent className="space-y-4 py-12">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Lock className="size-5" />
        </div>
        <div className="space-y-1.5">
          <h2 className="font-display text-xl font-semibold">
            {label} requires {plan}
          </h2>
          <p className="text-sm text-muted-foreground">
            {description ??
              `Activate ${plan} ($20/month · 1 business per subscription, or save up to 20% on multi-year terms) to unlock ${label.toLowerCase()} and every active Daraven module. Your existing business data stays intact in read-only mode.`}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link to="/upgrade">
              <Sparkles className="size-4" /> Activate {plan}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/pricing">
              See pricing <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Wrap any screen/section that requires an entitlement. */
export function FeatureGate({
  feature,
  plan,
  children,
}: {
  feature: FeatureKey;
  plan?: string;
  children: ReactNode;
}) {
  const { can, loading } = useSubscription();
  if (loading) return <Skeleton className="h-64 w-full" />;
  if (!can(feature)) return <UpgradePrompt feature={feature} plan={plan} />;
  return <>{children}</>;
}
