import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/legal-page";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  LEGAL_VENUE,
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
      subtitle={`How ${LEGAL_ENTITY_NAME} (operated by ${LEGAL_PARENT_ENTITY}) collects, stores, and protects workspace, customer, and compliance records.`}
      effectiveDate={PRIVACY_EFFECTIVE}
      version={PRIVACY_VERSION}
      summaryTitle="Plain-language privacy commitments"
      summaryBody={
        <p>
          Your business records stay tenant-isolated and are never sold or shared with third-party
          advertisers. Tax documents, receipts, and backups remain accessible for export even if a
          subscription lapses.
        </p>
      }
      sections={[
        {
          id: "data-we-collect",
          title: "1. Data we process",
          body: (
            <p>
              We process account identity, shop configuration, catalog, POS sales, inventory,
              accounting, payroll, and tax compliance records entered by authorized workspace users.
            </p>
          ),
        },
        {
          id: "security",
          title: "2. Isolation & security",
          body: (
            <p>
              Access is scoped by active workspace membership and role permissions. Sensitive
              government identifiers and third-party integration tokens use server-side encryption.
            </p>
          ),
        },
        {
          id: "contact",
          title: "3. Contact & requests",
          body: (
            <p>
              Questions or data export/deletion requests can be sent to{" "}
              <a href={`mailto:${SUPPORT_EMAIL}`} className="underline">
                {SUPPORT_EMAIL}
              </a>{" "}
              ({LEGAL_ADDRESS}, {LEGAL_VENUE}).
            </p>
          ),
        },
      ]}
    />
  );
}
