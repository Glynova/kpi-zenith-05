import { createFileRoute, Link } from "@tanstack/react-router";

import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/inventory-accounting")({
  head: () =>
    buildPublicPageHead({
      title: "Automated Inventory & Cloud ERP — Daraven",
      description:
        "Real-time FIFO and AVCO valuation layers, made-from recipes, purchase orders, AP/AR tracking, and balanced ledger entries.",
      path: "/inventory-accounting",
    }),
  component: InventoryAccountingPage,
});

function InventoryAccountingPage() {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();
  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full bg-[var(--dl-bg)] text-[var(--dl-text)]">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={handleOpenWorkspace}
        activeNav="solutions"
      />
      <main className="mx-auto max-w-4xl px-5 py-14 sm:px-8 sm:py-20">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">
          Automated Inventory &amp; Cloud ERP
        </h1>
        <p className="mt-4 text-base leading-relaxed text-[var(--dl-mute)]">
          Eliminate manual spreadsheets with real-time FIFO and AVCO costing, BOM and made-from
          production, batch expiry and serial tracking, purchase orders, and AP/AR reconciliation.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            to="/auth"
            search={{ mode: "signup" }}
            className="dl-btn-pri inline-flex h-11 items-center justify-center rounded-lg px-5 text-sm font-semibold"
          >
            Start 14-day free trial
          </Link>
          <Link
            to="/pricing"
            className="inline-flex h-11 items-center justify-center rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-surface)] px-5 text-sm font-semibold text-[var(--dl-text)]"
          >
            View pricing
          </Link>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
