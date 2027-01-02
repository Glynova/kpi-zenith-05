import { createFileRoute } from "@tanstack/react-router";
import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/solutions/pos")({
  component: PosSolutionPage,
});

function PosSolutionPage() {
  return (
    <SolutionOverviewPage
      eyebrow="Offline Retail & F&B POS"
      title="Keep selling even when WiFi drops"
      summary="Fast barcode checkout, dine-in tables and production overview, split payments, batch expiry & serial tracking, receipt printing, shift X/Z readings, and automatic branch sync when you reconnect."
      highlights={[
        "IndexedDB offline checkout queue with automatic sync on reconnect",
        "USB/Bluetooth barcode scanning + camera scan on mobile",
        "Live receipt previews, ESC/POS thermal print, and email receipts",
        "Promo deals, loyalty points, gift cards, and manager PIN controls",
      ]}
      statValue="1 tap"
      statLabel="from sale to ledger entry"
    />
  );
}
