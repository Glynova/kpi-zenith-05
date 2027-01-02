import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal-page";
import {
  LEGAL_ENTITY_NAME,
  LEGAL_VENUE,
  SUPPORT_EMAIL,
  TERMS_EFFECTIVE,
  TERMS_VERSION,
} from "@/lib/legal";

export const Route = createFileRoute("/terms")({
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage
      docKey="terms"
      title="Terms of Service"
      subtitle="The terms governing access to and use of Daraven ERP & POS software, cloud sync, and related services."
      effectiveDate={TERMS_EFFECTIVE}
      version={TERMS_VERSION}
      summaryTitle="Summary"
      summaryBody={
        <p>
          By creating an account or using Daraven, you agree to these terms on behalf of yourself or
          your business entity. You retain ownership of your business records and transaction data.
        </p>
      }
      sections={[
        {
          id: "service-access",
          title: "1. Service Access",
          body: (
            <p>
              {LEGAL_ENTITY_NAME} grants you a limited, non-exclusive right to access and use
              Daraven for your internal business operations in accordance with your selected plan.
            </p>
          ),
        },
        {
          id: "accounts-and-security",
          title: "2. Accounts & Security",
          body: (
            <p>
              You are responsible for maintaining the confidentiality of account credentials, staff
              PINs, and permissions assigned inside your workspace.
            </p>
          ),
        },
        {
          id: "data-and-compliance",
          title: "3. Business Data & Compliance",
          body: (
            <p>
              You remain responsible for verifying tax rates, statutory payroll deductions, and
              regulatory filings generated from your workspace before submitting them to any
              authority.
            </p>
          ),
        },
        {
          id: "governing-law",
          title: "4. Governing Venue & Contact",
          body: (
            <p>
              Disputes are subject to competent courts in {LEGAL_VENUE}. For support or legal
              notices, contact{" "}
              <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
          ),
        },
      ]}
    />
  );
}
