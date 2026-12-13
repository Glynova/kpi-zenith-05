import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/utils";

export type FinancialTone = "nominal" | "warning" | "danger" | "accent" | "muted";

const INLINE_TONE_CLASS: Record<FinancialTone, string> = {
  nominal: "text-emerald-700 dark:text-emerald-400",
  warning: "text-amber-700 dark:text-amber-400",
  danger: "text-destructive",
  accent: "text-primary",
  muted: "text-muted-foreground",
};

/**
 * Single-elevation flat container with crisp 1px hairline border and zero drop-shadow.
 */
export function LedgerSurface({
  children,
  divided = false,
  className,
}: {
  children: ReactNode;
  divided?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card text-card-foreground",
        divided && "divide-y divide-border",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * Unboxed semantic status label — zero pill enclosures, color paired with explicit text.
 */
export function InlineStatus({
  children,
  tone = "muted",
  className,
}: {
  children: ReactNode;
  tone?: FinancialTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold tabular-nums",
        INLINE_TONE_CLASS[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * Horizontal hairline-divided KPI summary bar (2-4 columns) replacing heavy gradient boxes.
 */
export type KpiStripItem = {
  id: string;
  label: string;
  value: string;
  meta?: string;
  tone?: FinancialTone;
};

export function KpiStrip({
  items,
  columns,
  className,
}: {
  items: KpiStripItem[];
  columns?: 2 | 3 | 4;
  className?: string;
}) {
  const colClass =
    columns === 2
      ? "sm:grid-cols-2"
      : columns === 3
        ? "sm:grid-cols-3"
        : columns === 4
          ? "sm:grid-cols-2 lg:grid-cols-4"
          : items.length <= 2
            ? "sm:grid-cols-2"
            : items.length === 3
              ? "sm:grid-cols-3"
              : "sm:grid-cols-2 lg:grid-cols-4";

  return (
    <dl
      className={cn(
        "grid grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:divide-x sm:divide-y-0",
        colClass,
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.id} className="min-w-0 px-4 py-3.5 sm:px-5">
          <dt className="text-xs font-medium text-muted-foreground">{item.label}</dt>
          <dd
            className={cn(
              "mt-1 font-display text-xl font-semibold tracking-tight tabular-nums sm:text-2xl",
              item.tone ? INLINE_TONE_CLASS[item.tone] : "text-foreground",
            )}
          >
            {item.value}
          </dd>
          {item.meta && (
            <dd className="mt-0.5 text-xs text-muted-foreground tabular-nums">{item.meta}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/**
 * Clean single-line segmented tab bar replacing rounded-full pill bars.
 */
export function SegmentedBar<T extends string>({
  value,
  onChange,
  options,
  variant = "segmented",
  className,
}: {
  value: T;
  onChange: (next: T) => void;
  options: Array<{ id: T; label: string }>;
  variant?: "segmented" | "underline";
  className?: string;
}) {
  if (variant === "underline") {
    return (
      <div
        role="tablist"
        className={cn(
          "flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border",
          className,
        )}
      >
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(opt.id)}
              className={cn(
                "-mb-px whitespace-nowrap shrink-0 border-b-2 pb-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                active
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      className={cn(
        "inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-muted/60 p-1",
        className,
      )}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              "whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
              active
                ? "bg-card text-foreground ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Clean single-line horizontal sub-navigation strip without pill capsules or icon boxes.
 */
export function FlatNavLinks({
  links,
  className,
}: {
  links: Array<{ to: string; search?: Record<string, string>; label: string; active?: boolean }>;
  className?: string;
}) {
  return (
    <nav
      className={cn(
        "flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-border pb-3",
        className,
      )}
    >
      {links.map((item) => (
        <Link
          key={`${item.to}-${item.label}`}
          to={item.to as never}
          {...(item.search ? { search: item.search as never } : {})}
          className={cn(
            "whitespace-nowrap shrink-0 text-xs font-semibold transition-colors duration-150 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            item.active ? "text-primary" : "text-muted-foreground",
          )}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Hairline ledger list row with quiet text hierarchy, tabular trailing amount, and optional chevron.
 */
export function LedgerRow({
  title,
  subtitle,
  leading,
  trailing,
  onClick,
  showChevron = false,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  leading?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  showChevron?: boolean;
  className?: string;
}) {
  const inner = (
    <>
      {leading && <div className="shrink-0 text-muted-foreground">{leading}</div>}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-foreground">{title}</div>
        {subtitle && (
          <div className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</div>
        )}
      </div>
      {(trailing || showChevron) && (
        <div className="flex shrink-0 items-center gap-2 text-right">
          {trailing}
          {showChevron && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "flex w-full min-w-0 items-center justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary",
          className,
        )}
      >
        {inner}
      </button>
    );
  }

  return (
    <div
      className={cn("flex w-full min-w-0 items-center justify-between gap-3 px-4 py-3", className)}
    >
      {inner}
    </div>
  );
}
