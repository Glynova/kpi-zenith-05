import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal-page";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  PRIVACY_EFFECTIVE,
  PRIVACY_VERSION,
  SUPPORT_EMAIL,
} from "@/lib/legal";
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () =>
    buildPublicPageHead({
      title: "Privacy Policy — Daraven ERP & POS",
      description: `How ${LEGAL_ENTITY_NAME} collects, protects, and processes workspace and account data.`,
      path: "/privacy",
    }),
  component: PrivacyRoute,
});

function PrivacyRoute() {
  return (
    <LegalPage
      docKey="privacy"
      title="Privacy Policy"
      subtitle={`How ${LEGAL_ENTITY_NAME} handles your account, shop, and customer records.`}
      effectiveDate={PRIVACY_EFFECTIVE}
      version={PRIVACY_VERSION}
      summaryTitle="Key privacy commitments"
      summaryBody={
        <p>
          {LEGAL_ENTITY_NAME}, operated by {LEGAL_PARENT_ENTITY}, processes business data solely to
          provide POS, inventory, accounting, and compliance workflows. We do not sell customer
          data.
        </p>
      }
      sections={[
        {
          id: "information-collected",
          title: "1. Information We Collect",
          body: (
            <p>
              We collect account identifiers (such as email and name), business configuration,
              inventory, sales transactions, and optional integration tokens authorized by you.
            </p>
          ),
        },
        {
          id: "how-we-use-data",
          title: "2. How We Use Your Data",
          body: (
            <p>
              Your records are used to operate your workspace, sync offline queues, generate
              receipts and tax reports, enforce access controls, and provide customer support.
            </p>
          ),
        },
        {
          id: "security",
          title: "3. Security & Retention",
          body: (
            <p>
              Sensitive credentials and integration tokens are restricted to server-side controls
              and encrypted storage. You may request account export or deletion by contacting us.
            </p>
          ),
        },
        {
          id: "contact",
          title: "4. Contact",
          body: (
            <p>
              Questions regarding this policy can be sent to{" "}
              <a className="text-primary underline" href={`mailto:${SUPPORT_EMAIL}`}>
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
