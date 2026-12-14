import { Link } from "@tanstack/react-router";
import { Clock, Globe2 } from "lucide-react";

import { BackHeader, PageStage } from "@/components/shop-ui";
import { ONLINE_SELLING_STATUS_LABEL } from "@/lib/commerce/availability";

export function OnlineSellingComingSoon() {
  return (
    <PageStage size="narrow">
      <BackHeader title="Online selling" backTo="/more" />

      <section
        aria-labelledby="online-selling-coming-soon-heading"
        className="rounded-[12px] border border-border bg-card p-6 text-card-foreground shadow-[var(--shadow-card)] sm:p-8"
      >
        <div className="flex items-center gap-3">
          <div className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
            <Globe2 className="size-5" aria-hidden="true" />
          </div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-warning">
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{ONLINE_SELLING_STATUS_LABEL}</span>
          </div>
        </div>

        <h2
          id="online-selling-coming-soon-heading"
          className="mt-5 text-balance font-display text-2xl font-bold tracking-tight text-foreground"
        >
          Online selling is coming soon
        </h2>

        <p className="mt-2.5 max-w-prose text-sm leading-relaxed text-muted-foreground">
          Marketplace channel connections and online SKU syncing are temporarily paused while we
          prepare this experience. Your in-store POS, stock tracking, and daily accounting tools
          remain ready to use.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            to="/more"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[10px] bg-primary px-5 py-2.5 font-display text-sm font-semibold whitespace-nowrap text-primary-foreground shadow-[var(--shadow-fab)] transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Back to More
          </Link>
          <Link
            to="/stock"
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-[10px] border border-border bg-card px-5 py-2.5 font-display text-sm font-semibold whitespace-nowrap text-foreground transition hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Manage in-store stock
          </Link>
        </div>
      </section>
    </PageStage>
  );
}
