import { createFileRoute } from "@tanstack/react-router";

import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/solutions/pos")({
  component: PosSolutionPage,
});

function PosSolutionPage() {
  return (
    <SolutionOverviewPage
      eyebrow="Point of Sale"
      title="Offline Retail & F&B Point of Sale"
      summary="Fast barcode checkout, split payments, batch expiry and serial tracking, receipt printing, shift X/Z readings, and automatic branch sync when you reconnect."
      highlights={[
        "Works offline with automatic sync once WiFi returns",
        "Barcode scanning, variants, add-ons, and split tenders",
        "Batch expiry, serial numbers, and FIFO/AVCO deduction",
        "Shift cash drawer tracking with X/Z reading reports",
      ]}
      statValue="99.9%"
      statLabel="Offline checkout uptime"
    />
  );
}
