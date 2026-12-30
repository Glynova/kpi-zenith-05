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
  head: () => ({
    ...buildPublicPageHead({
      title: `Privacy Policy | ${LEGAL_ENTITY_NAME}`,
      description: `Privacy Policy explaining how ${LEGAL_ENTITY_NAME} handles business, staff, and customer data.`,
      path: "/privacy",
    }),
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage
      docKey="privacy"
      title="Privacy Policy"
      subtitle={`How ${LEGAL_ENTITY_NAME}, operated by ${LEGAL_PARENT_ENTITY}, collects, uses, and protects your workspace data.`}
      effectiveDate={PRIVACY_EFFECTIVE}
      version={PRIVACY_VERSION}
      summaryTitle="Summary"
      summaryBody={
        <p>
          We process business, staff, and transaction records only to operate your POS, inventory,
          payroll, and accounting workspace, and to comply with applicable data privacy laws.
        </p>
      }
      sections={[
        {
          id: "information-collected",
          title: "Information We Collect",
          body: (
            <p>
              We store account credentials, business profile settings, catalog and inventory
              records, sales transactions, payroll profiles, and audit logs entered into your
              workspace.
            </p>
          ),
        },
        {
          id: "how-used",
          title: "How We Use Information",
          body: (
            <p>
              Data is used to authenticate users, sync offline POS activity, calculate inventory and
              tax reports, process billing, and provide customer support.
            </p>
          ),
        },
        {
          id: "security",
          title: "Security & Retention",
          body: (
            <p>
              Access is controlled through tenant-scoped policies, role permissions, and audit
              trails. Records are retained while your account remains active or as required by law.
            </p>
          ),
        },
        {
          id: "contact",
          title: "Your Rights & Contact",
          body: (
            <p>
              You may request access, correction, or deletion of personal data by contacting{" "}
              <a className="text-[var(--dl-sky)] hover:underline" href={`mailto:${SUPPORT_EMAIL}`}>
                {SUPPORT_EMAIL}
              </a>{" "}
              or writing to {LEGAL_ADDRESS}.
            </p>
          ),
        },
      ]}
    />
  );
}
