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
    headline: "Stock you can trust, in every location",
    summary: "One view of warehouses, shops and supplier stock, with alerts before you run out.",
    bullets: [
      "Multi-location stock and transfers",
      "Barcode scanning and batch tracking",
      "Automatic reorder points",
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

export type PosDemoProduct = {
  id: string;
  name: string;
  priceUsd: number;
  initialStock: number;
};

export const POS_DEMO_PRODUCTS: readonly PosDemoProduct[] = [
  { id: "phone-case", name: "Phone case", priceUsd: 6, initialStock: 24 },
  { id: "usb-c-cable", name: "USB-C cable", priceUsd: 4, initialStock: 40 },
  { id: "power-bank", name: "Power bank", priceUsd: 22, initialStock: 9 },
  { id: "earbuds", name: "Earbuds", priceUsd: 34, initialStock: 6 },
  { id: "desk-lamp", name: "Desk lamp", priceUsd: 18, initialStock: 12 },
  { id: "webcam", name: "Webcam", priceUsd: 45, initialStock: 4 },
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
    question: "Which stores and marketplaces can I connect?",
    answer:
      "Daraven connects to the major store builders and marketplaces, and orders sync both ways. Most sellers are connected and selling within a day.",
  },
  {
    question: "Who handles returns and customer support?",
    answer:
      "Returns flow back through the network to the right supplier, and your customers see branded tracking and updates under your name.",
  },
  {
    question: "How do suppliers join the network?",
    answer:
      "Suppliers apply, pass a verification check, then upload their catalogue and connect stock and shipping. Verified suppliers are rated by sellers over time.",
  },
  {
    question: "Do I need separate POS or accounting software?",
    answer:
      "No. The POS, inventory management and accounting are part of Daraven and share one database, so a sale in store or online updates stock and your books together.",
  },
  {
    question: "Is our data secure?",
    answer:
      "Data is encrypted in transit and at rest, access is role-based, and every change is recorded in an audit trail.",
  },
];

export const LANDING_PLAN_HIGHLIGHTS: readonly string[] = [
  "Full POS, inventory management and accounting",
  "Supplier network and automatic order routing",
  "Logistics, tracking and returns",
  "Unlimited users, stores and 24/24 modules",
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
