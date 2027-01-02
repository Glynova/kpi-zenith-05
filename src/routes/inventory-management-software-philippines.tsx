import { createFileRoute } from "@tanstack/react-router";
import { SolutionOverviewPage } from "@/components/landing/solution-page";

export const Route = createFileRoute("/inventory-management-software-philippines")({
  component: InventoryPhilippinesPage,
});

function InventoryPhilippinesPage() {
  return (
    <SolutionOverviewPage
      eyebrow="Philippines Retail, F&B & Wholesale"
      title="Inventory, POS & BIR CAS compliance in one workspace"
      summary="Built for Philippine businesses needing offline POS, FIFO/AVCO costing, GCash/QR Ph payments, Senior & PWD VAT exemptions, X/Z-Readings, E-Journal, and EWT/CWT Form 2307."
      highlights={[
        "VAT-registered, Non-VAT 3%/8%, and VAT-exempt sales & receipts",
        "PTU, MIN, and POS supplier accreditation disclosures on receipts",
        "RELIEF SLS & SLP .DAT exports and BIR books of accounts",
        "Time Clock, PH statutory payroll (SSS/PhilHealth/Pag-IBIG/WTax), and payslips",
      ]}
      statValue="100%"
      statLabel="ready for offline & branch ops"
    />
  );
}
