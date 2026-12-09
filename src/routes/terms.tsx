import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { BackHeader, GroupCard, PageStage } from "@/components/shop-ui";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  LEGAL_VENUE,
  PRIVACY_EFFECTIVE,
  TERMS_EFFECTIVE,
  SUPPORT_EMAIL,
} from "@/lib/legal";

export const Route = createFileRoute("/terms")({
  component: () => <TermsAndPrivacyPage initialTab="terms" />,
});

export function TermsAndPrivacyPage({
  initialTab = "terms",
}: {
  initialTab?: "terms" | "privacy";
}) {
  const [tab, setTab] = useState<"terms" | "privacy">(initialTab);

  return (
    <div className="min-h-screen bg-background px-5 py-7 sm:px-8 sm:py-9 md:px-10">
      <PageStage size="narrow">
        <BackHeader title="Terms and privacy" backTo="/" />

        <div className="grid max-w-md grid-cols-2 rounded-2xl bg-card p-1.5 shadow-sm ring-1 ring-border">
          <button
            type="button"
            onClick={() => setTab("terms")}
            className={
              tab === "terms"
                ? "h-10 rounded-xl bg-pill-active text-sm font-semibold text-pill-active-foreground"
                : "h-10 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground"
            }
          >
            Terms of use
          </button>
          <button
            type="button"
            onClick={() => setTab("privacy")}
            className={
              tab === "privacy"
                ? "h-10 rounded-xl bg-pill-active text-sm font-semibold text-pill-active-foreground"
                : "h-10 rounded-xl text-sm font-semibold text-muted-foreground hover:text-foreground"
            }
          >
            Privacy
          </button>
        </div>

        {tab === "terms" ? (
          <div className="space-y-4">
            <div className="rounded-[22px] bg-secondary p-5 text-foreground">
              <p className="font-display text-sm font-bold text-primary dark:text-blue-300">
                In short
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                Your shop data belongs to you. You can export or delete your account anytime. Keep
                your staff logins safe, and use Daraven honestly for your business.
              </p>
            </div>

            <GroupCard className="space-y-4 p-5 text-sm leading-relaxed text-muted-foreground">
              <p className="text-xs font-semibold text-muted-foreground">
                Effective {TERMS_EFFECTIVE} · {LEGAL_ENTITY_NAME} ({LEGAL_PARENT_ENTITY})
              </p>
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  1. Your account & shop
                </h2>
                <p className="mt-1">
                  You must keep your account details and password private. Owners are responsible
                  for the roles and permissions given to cashiers, managers, and stock staff.
                </p>
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  2. Plans & billing
                </h2>
                <p className="mt-1">
                  New businesses include a 14-day All-Access free trial without obligation. Paid
                  All-Access subscriptions ($20/month base USD per business across 1, 3, 6, 12, 24,
                  36, or 60-month terms) convert to PHP at checkout via PayMongo or QR Ph. Cancel
                  anytime from Plan and billing; your business data stays preserved.
                </p>
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  3. Receipts & tax compliance
                </h2>
                <p className="mt-1">
                  Daraven organizes VAT, Senior/PWD discounts, and daily totals to help your
                  accountant. Official BIR registration and filings remain your business
                  responsibility.
                </p>
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  4. Venue & support
                </h2>
                <p className="mt-1">
                  Operated by {LEGAL_PARENT_ENTITY}, {LEGAL_ADDRESS}. Disputes fall under the laws
                  of {LEGAL_VENUE}. Need help? Email {SUPPORT_EMAIL}.
                </p>
              </div>
            </GroupCard>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-[22px] bg-emerald-50 p-5 text-foreground dark:bg-emerald-500/15">
              <p className="font-display text-sm font-bold text-emerald-700 dark:text-emerald-300">
                In short
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                We only collect what is needed to run your shop, print receipts, and back up your
                records. We never sell your customer list or sales numbers to anyone.
              </p>
            </div>

            <GroupCard className="space-y-4 p-5 text-sm leading-relaxed text-muted-foreground">
              <p className="text-xs font-semibold text-muted-foreground">
                Effective {PRIVACY_EFFECTIVE} · Data Privacy Act aligned
              </p>
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  1. What we save
                </h2>
                <p className="mt-1">
                  Your shop profile, items, stock counts, sales receipts, customer balances, and
                  staff time logs are stored solely to keep your shop running across devices.
                </p>
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  2. Exporting & deleting
                </h2>
                <p className="mt-1">
                  You can download a full backup of your items and sales from Settings &rarr; Back
                  up and export, or permanently close your account from Settings &rarr; Delete
                  account.
                </p>
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-foreground">3. Contact us</h2>
                <p className="mt-1">
                  Questions about your privacy? Reach our privacy desk at {SUPPORT_EMAIL}.
                </p>
              </div>
            </GroupCard>
          </div>
        )}
      </PageStage>
    </div>
  );
}
