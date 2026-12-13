import type { LucideIcon } from "lucide-react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

import { cn } from "@/lib/utils";
import { Sparkline } from "@/components/sparkline";

export type StatTone = "default" | "success" | "warning" | "destructive" | "gold";

const TONE: Record<StatTone, { text: string }> = {
  default: { text: "text-foreground" },
  success: { text: "text-success" },
  warning: { text: "text-warning" },
  destructive: { text: "text-destructive" },
  gold: { text: "text-gold" },
};

/**
 * Premium KPI tile: label, value, optional delta vs. the comparison period and
 * an optional sparkline. All numbers are supplied by the caller.
 */
export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = "default",
  delta,
  deltaLabel,
  series,
  invertDelta = false,
  error = false,
  className,
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: LucideIcon;
  tone?: StatTone;
  /** Percent change vs. the previous period. Null/undefined hides the pill. */
  delta?: number | null;
  deltaLabel?: string;
  series?: number[];
  /** When true, a decrease is treated as good (e.g. expenses). */
  invertDelta?: boolean;
  error?: boolean;
  className?: string;
}) {
  const t = TONE[tone];
  const hasDelta = !error && typeof delta === "number" && Number.isFinite(delta);
  const up = hasDelta && (delta as number) > 0.05;
  const down = hasDelta && (delta as number) < -0.05;
  const good = invertDelta ? down : up;
  const bad = invertDelta ? up : down;
  const DeltaIcon = up ? ArrowUpRight : down ? ArrowDownRight : Minus;

  return (
    <dl className={cn("shop-card relative isolate min-h-32 overflow-hidden p-6", className)}>
      <div className="flex items-start justify-between gap-3">
        <dt className="min-w-0 truncate text-[13px] font-semibold text-muted-foreground">
          {label}
        </dt>
        {Icon && (
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-muted">
            <Icon className={cn("size-4", t.text)} />
          </span>
        )}
      </div>

      <dd
        className={cn(
          "mt-2.5 truncate font-display font-extrabold tracking-tight tabular-nums",
          value.length > 12 ? "text-2xl" : "text-3xl sm:text-4xl",
        )}
      >
        {error ? "—" : value}
      </dd>

      <div className="mt-2.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {error ? (
            <span className="mt-1 block truncate text-sm text-destructive" role="status">
              Could not load
            </span>
          ) : null}
          {hasDelta && (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums",
                good
                  ? "border-success/30 bg-success/10 text-success"
                  : bad
                    ? "border-destructive/30 bg-destructive/10 text-destructive"
                    : "border-border bg-muted/40 text-muted-foreground",
              )}
            >
              <DeltaIcon className="size-3" />
              {Math.abs(delta as number).toFixed(1)}%
            </span>
          )}
          {!error && (sub || deltaLabel) && (
            <span className="mt-1.5 block truncate text-[13px] font-medium text-muted-foreground sm:text-sm">
              {sub ?? deltaLabel}
            </span>
          )}
        </div>
        {!error && series && series.length > 1 && (
          <Sparkline
            data={series}
            className="h-8 w-20 shrink-0 opacity-90"
            stroke={
              tone === "success"
                ? "hsl(var(--success))"
                : tone === "warning"
                  ? "hsl(var(--warning))"
                  : tone === "destructive"
                    ? "hsl(var(--destructive))"
                    : tone === "gold"
                      ? "hsl(var(--gold))"
                      : "hsl(var(--primary))"
            }
          />
        )}
      </div>
    </dl>
  );
}
