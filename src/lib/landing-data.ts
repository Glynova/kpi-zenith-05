import { ALL_ACCESS_TERMS, formatUSD, type AllAccessTermSpec } from "@/lib/billing";

export type LandingStat = {
  value: number;
  suffix: string;
  decimals: number;
  label: string;
};

export const LANDING_STATS: readonly LandingStat[] = [
  { value: 850, suffix: "+", decimals: 0, label: "Verified suppliers" },
  { value: 12000, suffix: "+", decimals: 0, label: "Sellers and merchants" },
  { value: 98.6, suffix: "%", decimals: 1, label: "Orders delivered on time" },
  { value: 35, suffix: "", decimals: 0, label: "Countries reached" },
];

export type LandingModuleKey =
  "Suppliers" | "Dropshipping" | "Logistics" | "POS" | "Inventory" | "Accounting";

export type LandingModuleSpec = {
  key: LandingModuleKey;
  headline: string;
  summary: string;
  bullets: readonly string[];
  statValue: string;
  statLabel: string;
};

export const LANDING_MODULES: readonly LandingModuleSpec[] = [
  {
    key: "Suppliers",
    headline: "A verified supplier network, ready to sell",
    summary: "Tap into vetted suppliers with live stock, clear lead times and agreed pricing.",
    bullets: [
      "Verified supplier profiles and ratings",
      "Live stock and price sync",
      "Bulk catalogue import in minutes",
    ],
    statValue: "850+",
    statLabel: "verified suppliers",
  },
  {
    key: "Dropshipping",
    headline: "Orders that route themselves",
    summary:
      "Each sale goes to the best supplier automatically, and tracking flows back to your customer.",
    bullets: [
      "Routing by stock, cost and speed",
      "Branded tracking and returns",
      "One-click store connections",
    ],
    statValue: "5 min",
    statLabel: "from checkout to supplier",
  },
  {
    key: "Logistics",
    headline: "Track every parcel, end to end",
    summary: "Compare carriers, watch shipments in real time and catch delays before customers do.",
    bullets: [
      "Multi-carrier rates and labels",
      "Live shipment tracking",
      "Delay alerts and rerouting",
    ],
    statValue: "98.6%",
    statLabel: "delivered on time",
  },
  {
    key: "POS",
    headline: "A point of sale that never goes out of sync",
    summary:
      "Ring up sales in store, at pop-ups or on the road. Every sale updates stock and your books instantly.",
    bullets: [
      "Works on phone, tablet or counter",
      "Offline mode that syncs later",
      "Cash, card and e-wallet payments",
    ],
    statValue: "1 tap",
    statLabel: "from sale to ledger entry",
  },
  {
    key: "Inventory",
    headline: "Stock you can trust, with locked costing",
    summary:
      "One consolidated balance per business, with FIFO or average costing, batch expiry alerts, serials, and cross-business Move Stock.",
    bullets: [
      "Single-location balance & cross-business Move Stock",
      "Barcode scanning, batch expiry & serial tracking",
      "Made-from recipes, add-on groups & bulk CSV/Excel import",
    ],
    statValue: "96%",
    statLabel: "average stock accuracy",
  },
  {
    key: "Accounting",
    headline: "Books that keep themselves",
    summary:
      "Sales, supplier payouts and expenses post to the ledger automatically, so closing the month is a review, not a rebuild.",
    bullets: [
      "Automatic bank reconciliation",
      "Invoices, bills and tax-ready reports",
      "Margin and cash flow dashboards",
    ],
    statValue: "38%",
    statLabel: "faster month-end close",
  },
];

export type ProductCostingInput = {
  supplierCost: number;
  shippingCost: number;
  feePct: number;
  targetMarginPct: number;
  ordersPerMonth: number;
};

export type ProductCostingResult = {
  landedCost: number;
  sellingPrice: number;
  feeAmount: number;
  profitPerOrder: number;
  profitPerMonth: number;
  segments: {
    supplierPct: number;
    shippingPct: number;
    feePct: number;
    profitPct: number;
  };
};

export function calculateProductCosting(input: ProductCostingInput): ProductCostingResult {
  const supplierCost = Math.max(0, input.supplierCost);
  const shippingCost = Math.max(0, input.shippingCost);
  const feePct = Math.max(0, Math.min(45, input.feePct));
  const targetMarginPct = Math.max(1, Math.min(85, input.targetMarginPct));
  const ordersPerMonth = Math.max(0, Math.round(input.ordersPerMonth));

  const landedCost = supplierCost + shippingCost;
  const takeHomeRatio = Math.max(0.05, 1 - (feePct + targetMarginPct) / 100);
  const sellingPrice = landedCost / takeHomeRatio;
  const feeAmount = (sellingPrice * feePct) / 100;
  const profitPerOrder = (sellingPrice * targetMarginPct) / 100;
  const profitPerMonth = profitPerOrder * ordersPerMonth;

  const safeDivisor = sellingPrice > 0 ? sellingPrice : 1;
  return {
    landedCost,
    sellingPrice,
    feeAmount,
    profitPerOrder,
    profitPerMonth,
    segments: {
      supplierPct: (supplierCost / safeDivisor) * 100,
      shippingPct: (shippingCost / safeDivisor) * 100,
      feePct: (feeAmount / safeDivisor) * 100,
      profitPct: (profitPerOrder / safeDivisor) * 100,
    },
  };
}

export type LandingFaqItem = {
  question: string;
  answer: string;
};

export const LANDING_FAQS: readonly LandingFaqItem[] = [
  {
    question: "Does Daraven POS work without WiFi or mobile data?",
    answer:
      "Yes. Daraven installs as a Progressive Web App backed by IndexedDB so cashiers can scan barcodes, apply discounts, record cash or digital sales, and print receipts completely offline. Queued receipts sync automatically when connection returns.",
  },
  {
    question: "Do I need separate POS, inventory, commerce, or payroll software?",
    answer:
      "No. Offline POS, FIFO/AVCO inventory costing, recipes and add-ons, Commerce (Sales Channels, Supplier Hub, and Online Storefront), Time Clock and employee payslips, Gmail drafts, and double-entry accounting all share one workspace.",
  },
  {
    question: "Which tax systems, daily close reports, and currencies are supported?",
    answer:
      "Daraven includes presets for Philippine BIR CAS (X-Readings, locked Z-Readings, E-Journal, RELIEF .DAT exports, and EWT/CWT Form 2307), Singapore GST, US sales tax, and custom global VAT/GST rules with multi-currency reporting.",
  },
  {
    question: "How does the 1 business per subscription rule work?",
    answer:
      "Each subscription covers one business workspace with one primary stock location, unlimited team members, and unlimited products. Additional businesses require their own subscription, and you can move stock between separate businesses with Move Stock.",
  },
  {
    question: "What is included in the $20/month All-Access plan?",
    answer:
      "After the 14-day free trial (no credit card required), $20 USD per month per business covers every active module—POS, inventory, Commerce, payroll and Time Clock, global tax and daily close, Gmail drafts, and audit logs—with 10% to 20% off multi-year billing terms.",
  },
  {
    question: "What happens to my data when a trial or subscription expires?",
    answer:
      "Your business enters read-only mode. Historical records, exports, printing, and Billing remain accessible while creating or editing transactions pauses until you renew via PayPal (USD), QR Ph (PHP), or eligible Philippine manual GCash promo.",
  },
];

export const LANDING_PLAN_HIGHLIGHTS: readonly string[] = [
  "1 business per subscription · 14-day free trial",
  "Unlimited team members & products",
  "Offline PWA POS, tables, promos, loyalty & gift cards",
  "FIFO/AVCO stock, batch expiry, serials & recipes/BOM",
  "Commerce: Sales Channels, Supplier Hub & Storefront",
  "Global tax, BIR X/Z-Readings, E-Journal & Form 2307",
  "Time Clock, employee payslips & statutory payroll",
  "Gmail OAuth drafts, backups & append-only audit logs",
];

export type LandingPricingDisplay = {
  term: AllAccessTermSpec;
  monthlyLabel: string;
  cadenceNote: string;
};

export function resolveLandingPricingDisplay(term: AllAccessTermSpec): LandingPricingDisplay {
  const monthlyLabel = formatUSD(term.monthlyUsd, { decimals: true });
  const totalLabel = formatUSD(term.totalUsd, { decimals: true });
  const savingsLabel = formatUSD(term.savingsUsd, { decimals: true });
  const cadenceLabel = term.months === 1 ? "month" : term.label.toLowerCase();

  const cadenceNote =
    term.discountPct > 0
      ? `Billed ${totalLabel} every ${cadenceLabel}. You save ${savingsLabel} (${term.discountPct}% off). Starts with a 14-day free trial.`
      : term.months === 1
        ? "Billed monthly after your 14-day free trial. Choose 1 yr to 5 yrs to save up to 20%."
        : `Billed ${totalLabel} every ${cadenceLabel}. Starts with a 14-day free trial; annual terms save up to 20%.`;

  return {
    term,
    monthlyLabel,
    cadenceNote,
  };
}

export function resolveDefaultLandingPricingTerm(): AllAccessTermSpec {
  return ALL_ACCESS_TERMS[0];
}

export function isValidWorkEmail(email: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
}
