import { createFileRoute } from "@tanstack/react-router";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  LEGAL_VENUE,
  SUPPORT_EMAIL,
  TERMS_EFFECTIVE,
  TERMS_VERSION,
} from "@/lib/legal";

const SECTIONS: LegalSection[] = [
  {
    id: "acceptance",
    title: "1. Acceptance of Terms",
    body: (
      <p>
        By accessing or using {LEGAL_ENTITY_NAME} (operated by {LEGAL_PARENT_ENTITY}), you agree to
        these Terms of Service. If you use the service on behalf of a business, you represent that
        you have authority to bind that business to these terms.
      </p>
    ),
  },
  {
    id: "accounts",
    title: "2. Accounts and Workspace Security",
    body: (
      <p>
        You are responsible for maintaining the confidentiality of your account credentials and for
        activity occurring inside your business workspace, including staff permissions and device
        access.
      </p>
    ),
  },
  {
    id: "subscriptions",
    title: "3. Subscriptions and Billing",
    body: (
      <p>
        Each subscription covers one business workspace and begins with a 14-day free trial where
        applicable. When a trial or subscription expires, historical records remain viewable and
        exportable in read-only mode until renewed.
      </p>
    ),
  },
  {
    id: "contact",
    title: "4. Contact and Venue",
    body: (
      <p>
        Disputes are governed by applicable law with venue in {LEGAL_VENUE}. Questions may be sent
        to {SUPPORT_EMAIL} or mailed to {LEGAL_ADDRESS}.
      </p>
    ),
  },
];

export const Route = createFileRoute("/terms")({
  component: TermsPage,
});

function TermsPage() {
  return (
    <LegalPage
      docKey="terms"
      title="Terms of Service"
      subtitle={`Rules and conditions governing your use of ${LEGAL_ENTITY_NAME} ERP & POS.`}
      effectiveDate={TERMS_EFFECTIVE}
      version={TERMS_VERSION}
      summaryTitle="Key highlights"
      summaryBody={
        <p>
          These terms cover workspace access, subscription billing (1 business per subscription),
          read-only data retention after expiry, and contact details for {LEGAL_PARENT_ENTITY}.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
