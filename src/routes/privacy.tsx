import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal-page";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  PRIVACY_EFFECTIVE,
  PRIVACY_VERSION,
  SUPPORT_EMAIL,
} from "@/lib/legal";

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage
      docKey="privacy"
      title="Privacy Policy"
      subtitle="How Daraven collects, uses, protects, and retains business and personal data across our ERP & POS platform."
      effectiveDate={PRIVACY_EFFECTIVE}
      version={PRIVACY_VERSION}
      summaryTitle="Summary"
      summaryBody={
        <p>
          {LEGAL_ENTITY_NAME} processes your account, workspace, and transaction data only to
          operate and secure the Daraven platform. We do not sell personal information to third
          parties.
        </p>
      }
      sections={[
        {
          id: "information-we-collect",
          title: "1. Information We Collect",
          body: (
            <p>
              We collect account credentials, business profile settings, inventory, sales, payroll,
              and tax records you enter into the workspace, along with basic security and sync logs.
            </p>
          ),
        },
        {
          id: "how-we-use-data",
          title: "2. How We Use Data",
          body: (
            <p>
              Data is used to provide POS, inventory, accounting, and tax compliance features, keep
              offline devices synchronized, deliver receipts and notifications, and protect accounts
              against abuse.
            </p>
          ),
        },
        {
          id: "security-and-retention",
          title: "3. Security & Retention",
          body: (
            <p>
              We apply role-based access controls, encryption in transit, and audit trails for
              financial and compliance records. You may request account export or deletion subject
              to applicable tax retention laws.
            </p>
          ),
        },
        {
          id: "contact",
          title: "4. Contact",
          body: (
            <p>
              Questions about privacy can be sent to{" "}
              <a className="underline" href={`mailto:${SUPPORT_EMAIL}`}>
                {SUPPORT_EMAIL}
              </a>{" "}
              or {LEGAL_ADDRESS}.
            </p>
          ),
        },
      ]}
    />
  );
}
