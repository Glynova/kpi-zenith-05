import { createFileRoute } from "@tanstack/react-router";

import { LegalPage } from "@/components/legal-page";
import {
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  LEGAL_VENUE,
  SUPPORT_EMAIL,
  TERMS_EFFECTIVE,
  TERMS_VERSION,
} from "@/lib/legal";
import { buildPublicPageHead } from "@/lib/seo";

export const Route = createFileRoute("/terms")({
  head: () =>
    buildPublicPageHead({
      title: "Terms of Service — Daraven ERP & POS",
      description: `Terms governing your use of the ${LEGAL_ENTITY_NAME} platform.`,
      path: "/terms",
    }),
  component: TermsRoute,
});

function TermsRoute() {
  return (
    <LegalPage
      docKey="terms"
      title="Terms of Service"
      subtitle={`Service terms for ${LEGAL_ENTITY_NAME} workspaces and subscriptions.`}
      effectiveDate={TERMS_EFFECTIVE}
      version={TERMS_VERSION}
      summaryTitle="Summary"
      summaryBody={
        <p>
          By accessing {LEGAL_ENTITY_NAME} (operated by {LEGAL_PARENT_ENTITY}), you agree to use the
          service lawfully, protect team credentials, and review local tax settings with your
          accountant.
        </p>
      }
      sections={[
        {
          id: "accounts",
          title: "1. Accounts & Workspaces",
          body: (
            <p>
              You are responsible for maintaining the security of your account credentials and for
              all activity performed by authorized team members within your business workspace.
            </p>
          ),
        },
        {
          id: "billing",
          title: "2. Trials & Subscriptions",
          body: (
            <p>
              Subscriptions apply per business and renew according to the selected billing term
              unless cancelled before the next billing cycle.
            </p>
          ),
        },
        {
          id: "compliance",
          title: "3. Tax & Regulatory Compliance",
          body: (
            <p>
              While {LEGAL_ENTITY_NAME} provides reporting and audit tools, businesses remain
              responsible for verifying filings, permits, and statutory settings with local
              authorities.
            </p>
          ),
        },
        {
          id: "venue",
          title: "4. Governing Law & Support",
          body: (
            <p>
              Disputes are subject to applicable law in {LEGAL_VENUE}. Contact support at{" "}
              <a className="text-primary underline" href={`mailto:${SUPPORT_EMAIL}`}>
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
