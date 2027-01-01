import { createFileRoute } from "@tanstack/react-router";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  PRIVACY_EFFECTIVE,
  PRIVACY_VERSION,
  SUPPORT_EMAIL,
} from "@/lib/legal";

const SECTIONS: LegalSection[] = [
  {
    id: "data-collected",
    title: "1. Information We Process",
    body: (
      <p>
        {LEGAL_ENTITY_NAME} processes account details, business profile settings, inventory records,
        sales transactions, tax snapshots, and optional staff records that you choose to store in
        your workspace.
      </p>
    ),
  },
  {
    id: "how-used",
    title: "2. How We Use Information",
    body: (
      <p>
        Data is used strictly to operate POS, inventory, accounting, tax reporting, offline sync,
        and requested integrations inside your workspace. We do not sell merchant data.
      </p>
    ),
  },
  {
    id: "offline-storage",
    title: "3. Local & Offline Storage",
    body: (
      <p>
        To support offline POS operation, workspace caches and queued transactions may be stored in
        your browser&apos;s IndexedDB and localStorage until synchronized or cleared on sign-out.
      </p>
    ),
  },
  {
    id: "contact",
    title: "4. Privacy Requests",
    body: (
      <p>
        For access, export, correction, or deletion requests, contact {LEGAL_PARENT_ENTITY} at{" "}
        {SUPPORT_EMAIL} or {LEGAL_ADDRESS}.
      </p>
    ),
  },
];

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <LegalPage
      docKey="privacy"
      title="Privacy Policy"
      subtitle={`How ${LEGAL_ENTITY_NAME} collects, stores, and protects your business data.`}
      effectiveDate={PRIVACY_EFFECTIVE}
      version={PRIVACY_VERSION}
      summaryTitle="Summary"
      summaryBody={
        <p>
          Your business data belongs to your organization and is processed solely to provide the
          {LEGAL_ENTITY_NAME} ERP &amp; POS service, including offline caching on your devices.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
