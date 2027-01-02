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

export const Route = createFileRoute("/terms")({
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage
      docKey="terms"
      title="Terms of Service"
      subtitle={`Service terms governing ${LEGAL_ENTITY_NAME}, operated by ${LEGAL_PARENT_ENTITY}.`}
      effectiveDate={TERMS_EFFECTIVE}
      version={TERMS_VERSION}
      summaryTitle="Summary of terms"
      summaryBody={
        <p>
          Each All-Access subscription covers one active business workspace with a 14-day free
          trial. You retain full ownership of your sales, stock, payroll, and tax records.
        </p>
      }
      sections={[
        {
          id: "service-scope",
          title: "1. Workspace subscription",
          body: (
            <p>
              {LEGAL_ENTITY_NAME} provides POS, inventory, accounting, payroll, and tax compliance
              software. If a subscription expires, workspaces transition to read-only access so you
              can still print and export historical records.
            </p>
          ),
        },
        {
          id: "compliance",
          title: "2. Tax & regulatory responsibility",
          body: (
            <p>
              Workspace owners remain responsible for verifying local statutory tax registrations,
              receipt disclosures, and filing obligations in their jurisdiction.
            </p>
          ),
        },
        {
          id: "governing-law",
          title: "3. Governing law & contact",
          body: (
            <p>
              Venue for disputes is {LEGAL_VENUE}. Address: {LEGAL_ADDRESS}. Support:{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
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
