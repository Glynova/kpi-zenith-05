import { createFileRoute, Link } from "@tanstack/react-router";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  LEGAL_VENUE,
  SUPPORT_EMAIL,
  SUPPORT_FACEBOOK_URL,
  SUPPORT_INSTAGRAM_URL,
  TERMS_EFFECTIVE,
  TERMS_VERSION,
} from "@/lib/legal";
import { buildBreadcrumbSchema, buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/terms")({
  head: () =>
    buildPublicPageHead({
      title: "Terms and Conditions — Daraven ERP & POS",
      description:
        "Terms and Conditions governing access to and use of the Daraven supply chain, offline POS, inventory, and accounting platform.",
      path: "/terms",
      structuredData: [
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Terms and Conditions", path: "/terms" },
        ]),
      ],
    }),
  component: TermsPage,
});

const TERMS_SECTIONS: LegalSection[] = [
  {
    id: "acceptance",
    title: "Acceptance of Terms",
    body: (
      <>
        <p>
          These Terms and Conditions (&ldquo;Terms&rdquo;) constitute a binding legal agreement
          between you—acting on your own behalf or on behalf of the business entity you
          represent—and <strong>{LEGAL_PARENT_ENTITY}</strong>, operator of{" "}
          <strong>{LEGAL_ENTITY_NAME}</strong> (&ldquo;Daraven&rdquo;, &ldquo;we&rdquo;,
          &ldquo;our&rdquo;, or &ldquo;us&rdquo;).
        </p>
        <p>
          By creating a Daraven account, requesting a product demo, subscribing to an All-Access
          plan, or accessing any part of our web application, point-of-sale register, or related
          services (collectively, the &ldquo;Service&rdquo;), you acknowledge that you have read,
          understood, and agree to be bound by these Terms and our{" "}
          <Link to="/privacy" className="font-semibold text-[var(--dl-sky)] hover:underline">
            Privacy Policy
          </Link>
          .
        </p>
        <p>
          If you are accepting these Terms on behalf of a company, partnership, or store network,
          you represent that you have full authority to bind that organization. If you do not agree
          with these Terms, you must not access or use the Service.
        </p>
      </>
    ),
  },
  {
    id: "service-scope",
    title: "Platform Description & Scope",
    body: (
      <>
        <p>
          Daraven provides cloud-based business operations software connecting verified suppliers,
          retailers, food-service outlets, and logistics partners with integrated Point of Sale
          (POS), inventory management, bill-of-materials/production tracking, double-entry
          accounting, and multi-branch reporting.
        </p>
        <p>
          We continuously maintain and improve the Service and may add, update, or retire specific
          product features, integrations, or user interfaces from time to time without prior
          individual notice, provided core business data remains exportable.
        </p>
      </>
    ),
  },
  {
    id: "accounts-and-team",
    title: "Accounts, Accuracy & Team Access",
    body: (
      <>
        <p>
          To open and operate a workspace, you must provide accurate, complete, and verifiable
          account and business information, including a valid email address and accurate business
          registration details when configuring tax and receipt settings. We reserve the right to
          suspend or restrict accounts found to contain false, misleading, or fraudulent details.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Credential Security:</strong> You are responsible for safeguarding your login
            credentials, manager approval PINs, and device sessions. Notify{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-semibold text-[var(--dl-sky)] hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            immediately if you suspect unauthorized access.
          </li>
          <li>
            <strong>Staff Roles & Invitations:</strong> Business owners and administrators are
            solely responsible for inviting staff members, assigning permissions (such as manager,
            cashier, or stock roles), revoking departed team access, and verifying actions taken
            under their business workspace.
          </li>
          <li>
            <strong>Multi-Business Workspaces:</strong> Where one account accesses multiple shops or
            branches, you are responsible for maintaining accurate branch settings, inventory
            locations, and tax configurations for each entity.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "trials-and-billing",
    title: "Free Trial, Subscriptions & Billing",
    body: (
      <>
        <p>
          Daraven offers a <strong>14-day All-Access free trial</strong> per eligible new business
          so you can evaluate POS, inventory, accounting, and reporting features before committing
          to a paid subscription.
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>All-Access Pricing & Terms:</strong> Paid subscriptions start at a base rate of{" "}
            <strong>USD $20 per month per business</strong> across published multi-month and
            multi-year terms (1, 3, 6, 12, 24, 36, and 60 months), subject to applicable term
            discounts shown at checkout.
          </li>
          <li>
            <strong>Currency & Payment Gateways:</strong> Payments made through PayMongo or QR Ph
            are converted from USD to Philippine Pesos (PHP) at checkout using current foreign
            exchange rates; PayPal checkouts settle in USD. All payment processing is subject to the
            terms of the selected third-party gateway.
          </li>
          <li>
            <strong>Renewals, Promo Codes & Cancellations:</strong> Promotional codes apply only to
            eligible subscription terms and billing periods specified when issued. You may cancel
            renewal at any time from <strong>Plan and billing</strong> inside your workspace. After
            cancellation or expiration, active paid features pause at the end of the paid period,
            while your historical business records remain intact for export or reactivation.
          </li>
          <li>
            <strong>Refunds:</strong> Unless required by applicable consumer protection law or
            expressly approved in writing for verified duplicate billing or technical failure,
            completed subscription charges are non-refundable once the billing period begins.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Merchant Data Ownership & Acceptable Use",
    body: (
      <>
        <p>
          You retain full ownership of all catalog items, pricing, sales receipts, supplier records,
          customer contacts, images, and accounting entries you submit to Daraven (&ldquo;Merchant
          Data&rdquo;). You grant us a limited, non-exclusive license to host, process, back up, and
          display Merchant Data strictly as necessary to operate and support the Service.
        </p>
        <p>You agree not to use the Service to:</p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            Engage in unlawful commerce, tax evasion, fraudulent invoicing, money laundering, or
            sale of prohibited goods or services.
          </li>
          <li>
            Attempt to probe, scan, bypass tenant isolation, circumvent role or discount controls,
            or reverse-engineer any portion of the platform.
          </li>
          <li>
            Interfere with platform stability through automated scraping, excessive automated
            requests, malware distribution, or abuse of support/demo forms.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "tax-and-compliance",
    title: "Receipts, Accounting & Tax Compliance Notice",
    body: (
      <>
        <p>
          Daraven provides structured software tools to help businesses calculate VAT, Non-VAT
          percentage or income tax options, Senior Citizen / PWD statutory discounts, withholding
          tax (EWT/CWT) disclosures, X/Z-Readings, and Electronic Journal audit tapes.
        </p>
        <p>
          <strong>Important Compliance Responsibility:</strong> Daraven is a software tool and does
          not provide legal, tax, or certified public accounting advice. Entering valid Bureau of
          Internal Revenue (BIR) registration details—including TIN, Permit to Use (PTU), Machine
          Identification Number (MIN), supplier accreditation metadata, and official tax
          classifications—and securing all government permits, filings, and accreditations required
          for your jurisdiction remain solely your business&rsquo;s responsibility. You should
          verify outputs with your accountant or tax advisor before filing official returns.
        </p>
      </>
    ),
  },
  {
    id: "offline-and-availability",
    title: "Service Availability & Offline Register Sync",
    body: (
      <>
        <p>
          We work to maintain high platform uptime and data durability, though scheduled
          maintenance, internet outages, or third-party cloud interruptions may occasionally affect
          connectivity.
        </p>
        <p>
          When using offline POS queuing, sales and inventory adjustments are stored locally in your
          browser until your connection is restored. You are responsible for keeping browser storage
          intact and verifying pending sync items before clearing browser data or switching devices.
        </p>
      </>
    ),
  },
  {
    id: "third-party-services",
    title: "Third-Party Gateways & Integrations",
    body: (
      <>
        <p>
          The Service integrates with external infrastructure, authentication providers, and payment
          processors—such as Supabase, Google Sign-In, PayMongo, QR Ph, PayPal, and optional
          e-commerce channels. Your use of third-party services is governed by those
          providers&rsquo; independent terms and privacy policies, and Daraven is not liable for
          outages, holds, or fees assessed directly by third-party providers.
        </p>
      </>
    ),
  },
  {
    id: "intellectual-property",
    title: "Intellectual Property Rights",
    body: (
      <>
        <p>
          Except for Merchant Data, all software code, visual interfaces, database schemas, text,
          trademarks, logos, and documentation forming Daraven are the exclusive property of{" "}
          <strong>{LEGAL_PARENT_ENTITY}</strong> or its licensors and are protected under applicable
          intellectual property laws. No license is granted beyond your right to use the Service as
          permitted under these Terms.
        </p>
      </>
    ),
  },
  {
    id: "disclaimers",
    title: "Disclaimers of Warranties",
    body: (
      <>
        <p>
          TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, THE SERVICE IS PROVIDED ON AN &ldquo;AS
          IS&rdquo; AND &ldquo;AS AVAILABLE&rdquo; BASIS WITHOUT WARRANTIES OF ANY KIND, WHETHER
          EXPRESS, IMPLIED, OR STATUTORY, INCLUDING IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS
          FOR A PARTICULAR PURPOSE, ACCURACY OF FINANCIAL OR TAX OUTPUTS, AND NON-INFRINGEMENT. WE
          DO NOT WARRANT THAT THE SERVICE WILL BE UNINTERRUPTED, ERROR-FREE, OR FREE OF HARMFUL
          COMPONENTS.
        </p>
      </>
    ),
  },
  {
    id: "limitation-of-liability",
    title: "Limitation of Liability",
    body: (
      <>
        <p>
          TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, IN NO EVENT SHALL{" "}
          <strong>{LEGAL_PARENT_ENTITY.toUpperCase()}</strong>, ITS AFFILIATES, OFFICERS, OR
          EMPLOYEES BE LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY, OR
          PUNITIVE DAMAGES—INCLUDING LOSS OF PROFITS, REVENUE, INVENTORY, GOODWILL, TAX PENALTIES,
          OR BUSINESS INTERRUPTION—ARISING OUT OF OR RELATING TO YOUR USE OF THE SERVICE.
        </p>
        <p>
          OUR TOTAL AGGREGATE LIABILITY FOR ALL CLAIMS ARISING FROM OR RELATING TO THE SERVICE SHALL
          NOT EXCEED THE TOTAL SUBSCRIPTION FEES ACTUALLY PAID BY YOU TO DARAVEN DURING THE TWELVE
          (12) MONTHS IMMEDIATELY PRECEDING THE EVENT GIVING RISE TO THE CLAIM. NOTHING IN THESE
          TERMS EXCLUDES OR LIMITS LIABILITY THAT CANNOT LEGALLY BE EXCLUDED UNDER APPLICABLE LAW.
        </p>
      </>
    ),
  },
  {
    id: "suspension-termination",
    title: "Suspension, Export & Termination",
    body: (
      <>
        <p>
          You may export your catalog, sales, and accounting data at any time from{" "}
          <strong>Settings &rarr; Back up and export</strong> or close your account from{" "}
          <strong>Settings &rarr; Delete account</strong>.
        </p>
        <p>
          We may suspend or terminate access to a workspace immediately upon reasonable notice (or
          without prior notice in urgent security or fraud cases) if you materially breach these
          Terms, misuse payment or referral systems, or create security or legal risk for Daraven or
          other users.
        </p>
      </>
    ),
  },
  {
    id: "governing-law",
    title: "Governing Law & Dispute Venue",
    body: (
      <>
        <p>
          These Terms and any dispute or claim arising out of or relating to the Service shall be
          governed by and construed in accordance with the laws of the{" "}
          <strong>Republic of the Philippines</strong>, without regard to conflict-of-law
          principles.
        </p>
        <p>
          Both parties submit to the exclusive jurisdiction and venue of the proper courts located
          in <strong>{LEGAL_VENUE}, Philippines</strong> for resolving any formal legal action
          arising from these Terms.
        </p>
      </>
    ),
  },
  {
    id: "changes-and-contact",
    title: "Changes to Terms & Contact Information",
    body: (
      <>
        <p>
          We may revise these Terms periodically to reflect platform updates, pricing adjustments,
          or regulatory requirements. Material changes will be reflected by updating the effective
          date at the top of this page and, where appropriate, notifying account owners inside the
          app or by email. Continued use of the Service after updated Terms take effect constitutes
          acceptance of the revised Terms.
        </p>
        <div className="rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-4 text-sm space-y-1.5">
          <div className="font-semibold text-[var(--dl-text)]">{LEGAL_PARENT_ENTITY}</div>
          <div className="text-[var(--dl-mute)]">{LEGAL_ADDRESS}</div>
          <div>
            Support &amp; legal notices:{" "}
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

export function TermsPage() {
  return (
    <LegalPage
      docKey="terms"
      title="Terms and Conditions"
      subtitle="Clear rules covering account ownership, All-Access subscriptions, receipts and tax tools, platform boundaries, and governing law."
      effectiveDate={TERMS_EFFECTIVE}
      version={TERMS_VERSION}
      summaryTitle="Plain-language summary"
      summaryBody={
        <p>
          Your business retains ownership of its products, sales, customer records, and financial
          entries, and you can export your records anytime. Keep login credentials and staff roles
          secure, honor All-Access billing terms, and verify official BIR or local tax filings with
          your accountant.
        </p>
      }
      sections={TERMS_SECTIONS}
    />
  );
}
