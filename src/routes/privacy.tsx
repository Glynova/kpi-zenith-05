import { createFileRoute, Link } from "@tanstack/react-router";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  PRIVACY_EFFECTIVE,
  PRIVACY_VERSION,
  SUPPORT_EMAIL,
  SUPPORT_FACEBOOK_URL,
  SUPPORT_INSTAGRAM_URL,
} from "@/lib/legal";
import { buildBreadcrumbSchema, buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () =>
    buildPublicPageHead({
      title: "Privacy Policy — Daraven ERP & POS",
      description:
        "Privacy Policy explaining how Daraven collects, secures, retains, and protects business and shop data under Philippine Data Privacy Act standards.",
      path: "/privacy",
      structuredData: [
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Privacy Policy", path: "/privacy" },
        ]),
      ],
    }),
  component: PrivacyPage,
});

const PRIVACY_SECTIONS: LegalSection[] = [
  {
    id: "overview",
    title: "Overview & Scope",
    body: (
      <>
        <p>
          <strong>{LEGAL_PARENT_ENTITY}</strong> (&ldquo;Daraven&rdquo;, &ldquo;we&rdquo;,
          &ldquo;our&rdquo;, or &ldquo;us&rdquo;) respects your privacy and is committed to
          protecting the personal and commercial data entrusted to{" "}
          <strong>{LEGAL_ENTITY_NAME}</strong>.
        </p>
        <p>
          This Privacy Policy describes what information we collect, why we process it, how we
          safeguard access across shops and branches, and what rights you hold under the{" "}
          <strong>Philippine Data Privacy Act of 2012 (Republic Act No. 10173)</strong> and
          applicable data protection standards when you visit our website, request a demo, or
          operate a business workspace.
        </p>
      </>
    ),
  },
  {
    id: "information-collected",
    title: "Information We Collect",
    body: (
      <>
        <p>We collect only the information needed to provide, secure, and support the Service:</p>
        <ul className="list-disc space-y-2.5 pl-5">
          <li>
            <strong>Account & Business Profile Information:</strong> Full name, email address,
            optional Google sign-in profile metadata, assigned team role, business name, business
            address, currency/timezone settings, uploaded business logo, and optional tax
            registration metadata (such as TIN, VAT status, PTU, MIN, or accreditation details).
          </li>
          <li>
            <strong>Workspace Operational Data:</strong> Catalog items, SKUs, variants,
            bill-of-materials recipes, stock movements, warehouse balances, POS sales, receipts,
            held orders, table/production orders, double-entry ledger entries, supplier bills,
            customer records entered by your team, and employee shift/payroll logs.
          </li>
          <li>
            <strong>Subscription & Billing References:</strong> Plan selection, promotional code
            usage, currency conversions, billing invoices, and payment gateway status references
            from PayMongo, QR Ph, or PayPal. We do <strong>not</strong> directly collect or store
            raw credit/debit card numbers or banking PINs on our servers.
          </li>
          <li>
            <strong>Demo Requests & Partner Applications:</strong> Work email addresses, source
            pages, and selected plan interests submitted through the landing page demo booking form
            or affiliate partner onboarding forms.
          </li>
          <li>
            <strong>Technical & Security Diagnostics:</strong> Browser type, operating system,
            referring URLs, IP/request metadata supplied for authentication and audit trails,
            application logs, and error diagnostics needed to prevent abuse and troubleshoot issues.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "how-we-use",
    title: "How We Use Information",
    body: (
      <>
        <p>We process collected data strictly for legitimate operational purposes:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Authenticating users, enforcing role-based access rules, and isolating each business
            workspace from unrelated tenants.
          </li>
          <li>
            Running real-time POS checkouts, inventory deductions, supplier purchase orders,
            accounting ledgers, tax reports, and receipt printing or customer receipt emails
            requested by your staff.
          </li>
          <li>
            Managing 14-day free trials, All-Access subscriptions, payment reconciliation, and
            billing invoices.
          </li>
          <li>
            Responding to product demo requests, customer support inquiries, and security/fraud
            investigations.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "merchant-responsibility",
    title: "Merchant Control Over Customer & Staff Data",
    body: (
      <>
        <p>
          When your shop records customer names, contact emails, TINs, delivery notes, or employee
          attendance records inside Daraven, your business acts as the primary controller of those
          records. You are responsible for obtaining any required consent or delivering appropriate
          privacy notices to your customers and staff before storing their details or sending
          digital receipts through the platform.
        </p>
      </>
    ),
  },
  {
    id: "data-sharing",
    title: "How Information Is Shared",
    body: (
      <>
        <p>
          <strong>
            We never sell or rent your customer lists, sales metrics, or business data
          </strong>{" "}
          to advertisers or data brokers. We share information only in limited circumstances:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Authorized Workspace Members:</strong> Data within a shop is accessible to users
            you explicitly invite or assign according to their configured permissions.
          </li>
          <li>
            <strong>Payment & Infrastructure Providers:</strong> Necessary checkout and hosting data
            is processed by trusted third-party infrastructure, authentication, email delivery, and
            payment gateways (such as Supabase, PayMongo, QR Ph, and PayPal) bound by
            confidentiality and security commitments.
          </li>
          <li>
            <strong>Legal & Safety Obligations:</strong> We may disclose limited information where
            required by valid court order, subpoena, tax/regulatory inspection directed to us, or to
            protect the rights, safety, and security of Daraven users.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "security-controls",
    title: "Security & Tenant Isolation Safeguards",
    body: (
      <>
        <p>
          We employ technical and organizational safeguards designed to protect stored records,
          including encrypted HTTPS transport, row-level tenant access controls restricting queries
          to active business memberships, server-verified billing and admin role checks,
          formula-safe CSV/export sanitization, and immutable audit logging for sensitive financial
          events.
        </p>
        <p>
          No online system can guarantee absolute immunity from every threat, so we also encourage
          strong passwords, prompt revocation of former staff access, and secure handling of
          exported backups.
        </p>
      </>
    ),
  },
  {
    id: "retention-and-export",
    title: "Data Retention, Export & Account Deletion",
    body: (
      <>
        <p>
          We retain your workspace data for as long as your account remains active or as necessary
          to deliver the Service, resolve billing disputes, enforce our{" "}
          <Link to="/terms" className="font-semibold text-[var(--dl-sky)] hover:underline">
            Terms and Conditions
          </Link>
          , and satisfy statutory financial record-keeping duties.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Self-Service Backups:</strong> Workspace owners can download exports of items,
            transactions, tax reports, and ledger records at any time from{" "}
            <strong>Settings &rarr; Back up and export</strong>.
          </li>
          <li>
            <strong>Account Closure:</strong> You may request permanent account deletion from{" "}
            <strong>Settings &rarr; Delete account</strong> or by emailing{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-semibold text-[var(--dl-sky)] hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>
            . Deactivated or billing-audit records required by law or payment-dispute obligations
            may be retained securely for the legally mandated period before disposal.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "privacy-rights",
    title: "Your Privacy Rights Under RA 10173",
    body: (
      <>
        <p>
          Subject to applicable legal exceptions under the Philippine Data Privacy Act of 2012,
          eligible data subjects have the right to:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>Be informed about how personal information is collected and processed.</li>
          <li>
            Access personal data we hold about your account and request corrections to errors.
          </li>
          <li>
            Request erasure, blocking, or restriction of processing where data is no longer
            necessary or processed unlawfully.
          </li>
          <li>Obtain a portable electronic copy of your records.</li>
          <li>
            Lodge a complaint with the Philippine National Privacy Commission (NPC) if you believe
            your data privacy rights have been violated.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "browser-and-offline",
    title: "Local Storage & Offline POS Storage",
    body: (
      <>
        <p>
          Daraven uses essential browser cookies, local storage preferences (such as active business
          selection and light/dark theme choice), and IndexedDB storage exclusively to keep your
          session signed in and preserve queued POS transactions when your internet connection
          drops. We do not deploy third-party cross-site advertising trackers inside the workspace.
        </p>
      </>
    ),
  },
  {
    id: "changes-and-contact",
    title: "Policy Updates & Privacy Contact",
    body: (
      <>
        <p>
          We may update this Privacy Policy as our platform or applicable regulations evolve. When
          material changes occur, we update the version and effective date shown above and notify
          registered owners where appropriate.
        </p>
        <div className="rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-4 text-sm space-y-1.5">
          <div className="font-semibold text-[var(--dl-text)]">
            Data Protection Desk — {LEGAL_PARENT_ENTITY}
          </div>
          <div className="text-[var(--dl-mute)]">{LEGAL_ADDRESS}</div>
          <div>
            Privacy inquiries &amp; data requests:{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-semibold text-[var(--dl-sky)] hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs">
            <a
              href={SUPPORT_FACEBOOK_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--dl-sky)] hover:underline"
            >
              Facebook (daraven.erp)
            </a>
            <a
              href={SUPPORT_INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--dl-sky)] hover:underline"
            >
              Instagram (@daravenerp)
            </a>
          </div>
        </div>
      </>
    ),
  },
];

export function PrivacyPage() {
  return (
    <LegalPage
      docKey="privacy"
      title="Privacy Policy"
      subtitle="How Daraven collects, secures, stores, and protects business, team, and customer information across cloud and offline POS workflows."
      effectiveDate={PRIVACY_EFFECTIVE}
      version={PRIVACY_VERSION}
      summaryTitle="Plain-language summary"
      summaryBody={
        <p>
          We only collect and process data required to keep your shop running, process receipts and
          subscriptions, and preserve your backups. We never sell your customer lists or sales
          numbers, and you can export or delete your account anytime.
        </p>
      }
      sections={PRIVACY_SECTIONS}
    />
  );
}
