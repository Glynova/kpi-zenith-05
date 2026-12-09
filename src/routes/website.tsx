import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Check, ShoppingCart, Package, Receipt, Store } from "lucide-react";
import { BrandIdentity } from "@/components/brand-logo";
import {
  BackHeader,
  GroupCard,
  ListRow,
  PageStage,
  PrimaryButton,
  StatusPill,
} from "@/components/shop-ui";

export const Route = createFileRoute("/website")({
  component: WebsitePreviewPage,
});

export function WebsitePreviewPage() {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background px-4 py-6 sm:px-8 sm:py-8">
      <PageStage size="balanced">
        <div className="flex items-center justify-between">
          <BrandIdentity />
          <StatusPill tone="blue">Philippines</StatusPill>
        </div>
        <BackHeader
          title="Daraven overview"
          subtitle="Simple shop app for sales, stock, cash & tax."
          backTo="/more"
        />

        <div className="shop-navy-card p-6 sm:p-8">
          <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-lg space-y-2.5">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-[#E3B055]">
                Built for everyday Philippine shops
              </div>
              <h2 className="font-display text-2xl font-extrabold text-white sm:text-3xl">
                Sell fast, know your stock, and close the day in 1 minute.
              </h2>
              <p className="text-sm text-white/75">
                Works on any phone or desktop browser, with offline checkout, GCash QR Ph, Senior &
                PWD VAT tracking, and online shop sync.
              </p>
            </div>
            <div className="shrink-0">
              <PrimaryButton inline onClick={() => navigate({ to: "/dashboard" })}>
                Open your shop
              </PrimaryButton>
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <GroupCard>
            <ListRow
              leading={
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-secondary text-primary dark:text-blue-300">
                  <ShoppingCart className="size-5" />
                </span>
              }
              title="Fast phone POS"
              subtitle="Cash, GCash QR Ph, split pay, tables & held orders"
            />
            <ListRow
              leading={
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                  <Package className="size-5" />
                </span>
              }
              title="Smart stock counts"
              subtitle="Low-stock alerts, spoilage logs, recipes & batches"
            />
          </GroupCard>

          <GroupCard>
            <ListRow
              leading={
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Receipt className="size-5" />
                </span>
              }
              title="BIR-ready daily close"
              subtitle="Senior/PWD 20% log, VAT breakdown & accountant pack"
            />
            <ListRow
              leading={
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300">
                  <Store className="size-5" />
                </span>
              }
              title="Sell online & multi-business"
              subtitle="Shopee, Lazada, TikTok Shop & shareable store link"
            />
          </GroupCard>
        </div>

        <GroupCard className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="font-display text-lg font-bold text-foreground">
                One All-Access plan · $20/month per business
              </p>
              <p className="text-sm text-muted-foreground">
                Start with a 14-day All-Access free trial, then save up to 20% on multi-year terms.
                USD pricing converts cleanly to PHP at PayMongo & QR Ph checkout.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <StatusPill tone="green">
                <Check className="size-3.5" /> 14-day free trial
              </StatusPill>
              <StatusPill tone="blue">
                <Check className="size-3.5" /> 24/24 features included
              </StatusPill>
              <StatusPill tone="navy">
                <Check className="size-3.5" /> Up to 20% off multi-year
              </StatusPill>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Link
              to="/pricing"
              className="inline-flex h-11 items-center whitespace-nowrap rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              View All-Access terms
            </Link>
            <Link
              to="/terms"
              className="inline-flex h-11 items-center whitespace-nowrap rounded-full bg-muted px-5 text-sm font-semibold text-foreground hover:bg-secondary"
            >
              Terms and privacy
            </Link>
          </div>
        </GroupCard>
      </PageStage>
    </div>
  );
}
