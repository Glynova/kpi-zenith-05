import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal-page";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  LEGAL_VENUE,
  SUPPORT_EMAIL,
  TERMS_EFFECTIVE,
  TERMS_VERSION,
} from "@/lib/legal";
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/terms")({
  head: () => ({
    ...buildPublicPageHead({
      title: `Terms and Conditions | ${LEGAL_ENTITY_NAME}`,
      description: `Terms and Conditions governing use of ${LEGAL_ENTITY_NAME} ERP & POS.`,
      path: "/terms",
    }),
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage
      docKey="terms"
      title="Terms and Conditions"
      subtitle={`These terms govern access to ${LEGAL_ENTITY_NAME} ERP & POS, operated by ${LEGAL_PARENT_ENTITY}.`}
      effectiveDate={TERMS_EFFECTIVE}
      version={TERMS_VERSION}
      summaryTitle="Summary"
      summaryBody={
        <p>
          By creating an account or accessing {LEGAL_ENTITY_NAME}, you agree to these terms, our
          All-Access subscription billing rules, and our acceptable use standards.
        </p>
      }
      sections={[
        {
          id: "acceptance",
          title: "Acceptance of Terms",
          body: (
            <p>
              Access to {LEGAL_ENTITY_NAME} is provided by {LEGAL_PARENT_ENTITY} ({LEGAL_ADDRESS}).
              Using the workspace confirms you are authorized to bind your business to these terms.
            </p>
          ),
        },
        {
          id: "accounts",
          title: "Accounts & Access",
          body: (
            <p>
              You are responsible for safeguarding sign-in credentials, configuring team roles, and
              maintaining accurate business tax and compliance settings.
            </p>
          ),
        },
        {
          id: "billing",
          title: "Subscriptions & Billing",
          body: (
            <p>
              All-Access subscriptions cover one business per plan, starting with a 14-day free
              trial for eligible new businesses. Fees are billed per selected term and displayed
              before checkout.
            </p>
          ),
        },
        {
          id: "tax-compliance",
          title: "Tax & Compliance Notice",
          body: (
            <p>
              {LEGAL_ENTITY_NAME} provides configurable tax, receipt, payroll, and journal tools.
              You remain responsible for verifying filings, registrations, and local regulatory
              requirements with your accountant or tax authority.
            </p>
          ),
        },
        {
          id: "venue",
          title: "Governing Law & Contact",
          body: (
            <p>
              Disputes are subject to applicable laws with venue in {LEGAL_VENUE}. Contact{" "}
              <a className="text-[var(--dl-sky)] hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>
                {SUPPORT_EMAIL}
              </a>{" "}
              for support or legal notices.
            </p>
          ),
        },
      ]}
    />
  );
}
