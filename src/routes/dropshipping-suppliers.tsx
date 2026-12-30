import { createFileRoute, Link } from "@tanstack/react-router";

import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/dropshipping-suppliers")({
  head: () =>
    buildPublicPageHead({
      title: "Supplier & Dropshipping Workflows — Daraven",
      description:
        "Route orders, manage supplier catalogs, generate draft purchase orders from low-stock alerts, and track true landed margins.",
      path: "/dropshipping-suppliers",
    }),
  component: DropshippingSuppliersPage,
});

function DropshippingSuppliersPage() {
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
          Supplier &amp; Dropshipping Workflows
        </h1>
        <p className="mt-4 text-base leading-relaxed text-[var(--dl-mute)]">
          Connect catalogs, trigger draft purchase orders from low-stock thresholds, calculate
          landed unit costs, and keep returns tied directly to stock balances.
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
