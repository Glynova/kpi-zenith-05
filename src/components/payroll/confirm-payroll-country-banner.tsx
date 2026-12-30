import { Link } from "@tanstack/react-router";
import { AlertTriangle, Globe, Info } from "lucide-react";

import { Button } from "@/components/ui/button";

export function ConfirmPayrollCountryBanner({
  unconfirmedCount,
  affectedEmployeeCount,
  canConfirm = true,
  onAction,
  className,
}: {
  unconfirmedCount: number;
  affectedEmployeeCount: number;
  canConfirm?: boolean;
  onAction?: () => void;
  className?: string;
}) {
  if (unconfirmedCount <= 0) return null;

  const entityPhrase =
    unconfirmedCount === 1
      ? "1 legal entity has no payroll country assigned yet."
      : `${unconfirmedCount} legal entities have no payroll country assigned yet.`;
  const employeePhrase =
    affectedEmployeeCount > 0
      ? ` ${affectedEmployeeCount} active employee${affectedEmployeeCount === 1 ? "" : "s"} affected.`
      : "";

  if (!canConfirm) {
    return (
      <section
        role="status"
        aria-label="Payroll country pending confirmation"
        data-mode="readonly"
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-foreground ${className ?? ""}`}
      >
        <div className="flex min-w-0 items-start gap-3">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="space-y-0.5">
            <p className="font-semibold leading-snug">Payroll country pending confirmation</p>
            <p className="text-xs text-muted-foreground">
              {entityPhrase}
              {employeePhrase} Only an owner or admin can confirm the payroll country in Settings →
              Legal entities.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      role="status"
      aria-label="Confirm payroll country"
      data-mode="actionable"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground ${className ?? ""}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="space-y-0.5">
          <p className="font-semibold leading-snug">Confirm payroll country</p>
          <p className="text-xs text-muted-foreground">
            {entityPhrase}
            {employeePhrase} Auto statutory calculation stays blocked for new profiles until a
            country is confirmed.
          </p>
        </div>
      </div>

      {onAction ? (
        <Button type="button" size="sm" variant="outline" onClick={onAction} className="shrink-0">
          <Globe className="mr-1.5 size-3.5" />
          Confirm country
        </Button>
      ) : (
        <Button asChild size="sm" variant="outline" className="shrink-0">
          <Link to="/settings" search={{ tab: "entities" }}>
            <Globe className="mr-1.5 size-3.5" />
            Confirm country
          </Link>
        </Button>
      )}
    </section>
  );
}
