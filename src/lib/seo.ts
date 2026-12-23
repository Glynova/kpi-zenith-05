import { LANDING_FAQS, type LandingFaqItem } from "./landing-data";
import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  SUPPORT_EMAIL,
  SUPPORT_FACEBOOK_URL,
  SUPPORT_INSTAGRAM_URL,
} from "./legal";

export const SITE_NAME = "Daraven";
export const BRAND_FULL_NAME = "Daraven ERP & POS";
export const DEFAULT_OG_IMAGE_PATH = "/og-share.jpg";
export const DEFAULT_OG_IMAGE_WIDTH = "1376";
export const DEFAULT_OG_IMAGE_HEIGHT = "768";

export type SeoFaqEntry = {
  question: string;
  answer: string;
};

export const AEO_DIRECT_ANSWERS: readonly SeoFaqEntry[] = [
  {
    question: "What is Daraven ERP & POS?",
    answer:
      "Daraven ERP & POS is an all-in-one retail and supply-chain platform combining an offline-capable Point of Sale, real-time FIFO/AVCO inventory with batch expiry and serial number tracking, automated accounting, tax compliance, and a connected supplier and dropshipping network in one shared database.",
  },
  {
    question: "Does Daraven POS work without WiFi or mobile data?",
    answer:
      "Yes. Daraven runs as an installable Progressive Web App backed by IndexedDB and a precaching service worker, allowing cashiers to scan barcodes, check stock, apply discounts, print receipts, and record cash or e-wallet sales completely offline and sync automatically when reconnected.",
  },
  {
    question: "How much does Daraven All Access cost?",
    answer:
      "Daraven All Access costs $20 USD per month per business after a 14-day free trial (1 business per subscription, 1 primary location per business), with unlimited team members and products, and all active POS, inventory, Commerce, Payroll/Time Clock, Global Tax, Daily Close, Gmail drafts, and audit log modules included. Multi-year billing terms save 10% to 20%.",
  },
  {
    question: "How does Daraven support Philippine BIR CAS and global tax compliance?",
    answer:
      "Daraven ships dedicated tax packs for the Philippines (BIR CAS-ready sales journals, X-Readings, Z-Readings, E-Journal audit tapes, PTU/MIN receipt disclosures, SC/PWD discounts, and EWT/CWT Form 2307), Singapore GST, United States sales tax, and a configurable global VAT/GST pack.",
  },
];

export const PHILIPPINES_SEO_FAQS: readonly SeoFaqEntry[] = [
  {
    question: "Is Daraven ready for Philippine BIR VAT, Non-VAT, and CAS compliance?",
    answer:
      "Yes. Daraven supports PH VAT-registered (12% VAT, VAT-exempt, zero-rated), Non-VAT (3% percentage tax or 8% income tax), SC/PWD statutory 20% discounts, PTU/MIN receipt footers, sequential X-Readings and locked Z-Readings, E-Journal tapes, RELIEF SLS/SLP .DAT exports, and EWT/CWT Form 2307.",
  },
  {
    question: "Can Daraven handle sari-sari stores, cafes, hardware, and growing PH shops?",
    answer:
      "Yes. Every business gets a consolidated single-location balance with cross-business Move Stock, FIFO or Average Costing, barcode printing, batch expiration alerts, serial tracking for electronics/appliances, BOM/made-from recipes for food service, Commerce channels, Time Clock & payslips, and offline mobile/tablet POS with QR Ph, GCash, Maya, card, and cash.",
  },
  {
    question: "How much is Daraven in Philippine Pesos (PHP)?",
    answer:
      "Daraven All Access is $20/month USD (1 business per subscription) and converts transparently to live PHP rates at checkout via QR Ph or PayPal, starting with a full 14-day free trial and zero per-user fees. Eligible Philippine businesses can also apply for the ₱1,000/yr manual GCash Early Adopter promo.",
  },
  {
    question: "Can cashiers keep selling during brownouts or slow internet?",
    answer:
      "Yes. Cashiers install Daraven on Android, iOS, tablet, or desktop to record sales, deduct local stock, and queue receipts in IndexedDB without internet, syncing cleanly once connection returns.",
  },
];

export type CapabilityComparisonRow = {
  capability: string;
  daraven: string;
  typicalStack: string;
};

export const AEO_CAPABILITY_ROWS: readonly CapabilityComparisonRow[] = [
  {
    capability: "Offline POS & Sync",
    daraven: "Built-in IndexedDB + service worker queue for cash, card & QR",
    typicalStack: "Breaks when WiFi drops or requires paid add-on",
  },
  {
    capability: "Inventory Depth",
    daraven: "FIFO/AVCO costing, batch expiry, serials, BOM recipes & Move Stock",
    typicalStack: "Basic SKU count only; spreadsheets for expiry & recipes",
  },
  {
    capability: "Commerce & Email",
    daraven: "Sales Channels, Supplier Hub, Online Storefront & Gmail drafts",
    typicalStack: "Disconnected marketplace plugins & manual emails",
  },
  {
    capability: "Tax, Daily Close & Payroll",
    daraven: "BIR CAS X/Z-Readings, global VAT/GST, Time Clock & payslips",
    typicalStack: "External bookkeeping, attendance & payroll apps",
  },
  {
    capability: "Pricing Structure",
    daraven: "$20/mo All Access · 1 business per subscription · Unlimited team & products",
    typicalStack: "Separate fees per register, user, or module",
  },
];

export function resolveCanonicalOrigin(): string {
  const processEnv = typeof process !== "undefined" && process.env ? process.env : undefined;
  const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env;
  const candidate =
    processEnv?.APP_URL ||
    processEnv?.VITE_PUBLIC_APP_URL ||
    metaEnv?.VITE_PUBLIC_APP_URL ||
    "https://daraven.com";

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin.replace(/\/+$/, "");
    }
  } catch {
    // Fallback below
  }
  return "https://daraven.com";
}

export function normalizeCanonicalPath(path: string): string {
  const clean = (path || "/").split("?")[0]?.split("#")[0] || "/";
  if (clean === "/") return "/";
  return clean.startsWith("/") ? clean.replace(/\/+$/, "") : `/${clean.replace(/\/+$/, "")}`;
}

export function buildOrganizationSchema(origin = resolveCanonicalOrigin()) {
  return {
    "@type": "Organization",
    "@id": `${origin}/#organization`,
    name: BRAND_FULL_NAME,
    alternateName: SITE_NAME,
    legalName: LEGAL_PARENT_ENTITY,
    url: origin,
    email: SUPPORT_EMAIL,
    logo: {
      "@type": "ImageObject",
      url: `${origin}/icon-512.png`,
      width: 512,
      height: 512,
    },
    image: `${origin}${DEFAULT_OG_IMAGE_PATH}`,
    address: {
      "@type": "PostalAddress",
      streetAddress: LEGAL_ADDRESS,
      addressLocality: "Davao City",
      addressCountry: "PH",
    },
    sameAs: [SUPPORT_FACEBOOK_URL, SUPPORT_INSTAGRAM_URL],
    contactPoint: [
      {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: SUPPORT_EMAIL,
        availableLanguage: ["English", "Filipino"],
      },
    ],
  };
}

export function buildWebSiteSchema(origin = resolveCanonicalOrigin()) {
  return {
    "@type": "WebSite",
    "@id": `${origin}/#website`,
    url: origin,
    name: BRAND_FULL_NAME,
    alternateName: LEGAL_ENTITY_NAME,
    description:
      "All-in-one offline-capable POS, inventory management, automated accounting, tax compliance, and verified supplier dropshipping network.",
    inLanguage: "en",
    publisher: { "@id": `${origin}/#organization` },
  };
}

export function buildSoftwareApplicationSchema(
  origin = resolveCanonicalOrigin(),
  options?: {
    name?: string;
    description?: string;
    urlPath?: string;
    areaServed?: string;
    featureList?: readonly string[];
  },
) {
  const path = normalizeCanonicalPath(options?.urlPath ?? "/");
  return {
    "@type": "SoftwareApplication",
    "@id": `${origin}${path === "/" ? "" : path}/#software`,
    name: options?.name ?? BRAND_FULL_NAME,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "PointOfSale, InventoryManagement, AccountingERP",
    operatingSystem: "Web, Android, iOS, Windows, macOS",
    url: `${origin}${path}`,
    image: `${origin}${DEFAULT_OG_IMAGE_PATH}`,
    screenshot: `${origin}${DEFAULT_OG_IMAGE_PATH}`,
    description:
      options?.description ??
      "Daraven unites offline-ready POS, single-location inventory (FIFO/AVCO, expiry, serials, recipes) with cross-business Move Stock, Commerce channels, Time Clock & Payroll, automated accounting, BIR CAS & global tax packs, Gmail drafts, and append-only audit logs — 1 business per subscription.",
    publisher: { "@id": `${origin}/#organization` },
    ...(options?.areaServed ? { areaServed: options.areaServed } : {}),
    featureList: options?.featureList ?? [
      "Offline-ready PWA Point of Sale with IndexedDB queue sync",
      "Tables, production overview, promos, loyalty, gift cards & order types",
      "Single-location inventory with FIFO/AVCO costing & cross-business Move Stock",
      "Batch expiration alerts, serial numbers, stock counts & bulk CSV/Excel import",
      "Made-from recipes, Bill of Materials & shared add-on groups",
      "Commerce: Sales Channels, Supplier Hub & Online Storefront",
      "Time Clock (ID & barcode shift scanner), employee payslips & statutory payroll",
      "Daily close, cash drawer, X-Readings, locked Z-Readings & E-Journal",
      "Philippine BIR CAS Sales Journal, RELIEF .DAT & EWT/CWT Form 2307",
      "Global VAT/GST Country Tax Packs (PH, SG, US, XX)",
      "Gmail OAuth & 1-click Draft in Gmail workflows",
      "Append-only audit logs, backups & role-based permissions",
    ],
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: "16.00",
      highPrice: "20.00",
      offerCount: 7,
      url: `${origin}/pricing`,
      offers: [
        {
          "@type": "Offer",
          name: "Daraven All Access — 14-Day Free Trial",
          price: "0.00",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          url: `${origin}/auth?mode=signup`,
        },
        {
          "@type": "Offer",
          name: "Daraven All Access — Monthly",
          price: "20.00",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          url: `${origin}/pricing`,
        },
        {
          "@type": "Offer",
          name: "Daraven All Access — 5-Year Plan (20% Off)",
          price: "960.00",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          url: `${origin}/pricing`,
        },
      ],
    },
  };
}

export function buildFaqPageSchema(faqs: readonly (SeoFaqEntry | LandingFaqItem)[]) {
  return {
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function buildHowToSchema(options: {
  name: string;
  description: string;
  steps: readonly { name: string; text: string }[];
}) {
  return {
    "@type": "HowTo",
    name: options.name,
    description: options.description,
    step: options.steps.map((step, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: step.name,
      text: step.text,
    })),
  };
}

export function buildBreadcrumbSchema(
  items: readonly { name: string; path: string }[],
  origin = resolveCanonicalOrigin(),
) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: `${origin}${normalizeCanonicalPath(item.path)}`,
    })),
  };
}

export function buildPublicPageHead(options: {
  title: string;
  description: string;
  path: string;
  origin?: string;
  keywords?: string;
  ogType?: "website" | "article" | "product";
  noIndex?: boolean;
  imagePath?: string;
  imageAlt?: string;
  structuredData?: readonly Record<string, unknown>[];
}) {
  const origin = (options.origin ?? resolveCanonicalOrigin()).replace(/\/+$/, "");
  const cleanPath = normalizeCanonicalPath(options.path);
  const canonicalUrl = `${origin}${cleanPath}`;
  const ogImageUrl = `${origin}${options.imagePath ?? DEFAULT_OG_IMAGE_PATH}`;
  const imageAlt =
    options.imageAlt ?? "Daraven ERP & POS — Offline-ready Point of Sale, Inventory & Accounting";

  const meta: Array<Record<string, string>> = [
    { title: options.title },
    { name: "description", content: options.description },
    ...(options.keywords ? [{ name: "keywords", content: options.keywords }] : []),
    {
      name: "robots",
      content: options.noIndex
        ? "noindex, nofollow"
        : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
    },
    { property: "og:type", content: options.ogType ?? "website" },
    { property: "og:site_name", content: SITE_NAME },
    { property: "og:locale", content: "en_US" },
    { property: "og:url", content: canonicalUrl },
    { property: "og:title", content: options.title },
    { property: "og:description", content: options.description },
    { property: "og:image", content: ogImageUrl },
    { property: "og:image:secure_url", content: ogImageUrl },
    { property: "og:image:type", content: "image/jpeg" },
    { property: "og:image:width", content: DEFAULT_OG_IMAGE_WIDTH },
    { property: "og:image:height", content: DEFAULT_OG_IMAGE_HEIGHT },
    { property: "og:image:alt", content: imageAlt },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: options.title },
    { name: "twitter:description", content: options.description },
    { name: "twitter:image", content: ogImageUrl },
    { name: "twitter:image:alt", content: imageAlt },
  ];

  const links: Array<Record<string, string>> = [
    { rel: "canonical", href: canonicalUrl },
    { rel: "alternate", hrefLang: "en", href: canonicalUrl },
    { rel: "alternate", hrefLang: "x-default", href: canonicalUrl },
  ];

  const scripts =
    options.structuredData && options.structuredData.length > 0
      ? [
          {
            type: "application/ld+json",
            children: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": options.structuredData,
            }),
          },
        ]
      : [];

  return { meta, links, scripts };
}

export function buildHomeStructuredData(origin = resolveCanonicalOrigin()) {
  return [
    buildOrganizationSchema(origin),
    buildWebSiteSchema(origin),
    buildSoftwareApplicationSchema(origin),
    buildFaqPageSchema([...AEO_DIRECT_ANSWERS, ...LANDING_FAQS]),
    buildHowToSchema({
      name: "How to start selling with Daraven ERP & POS in minutes",
      description:
        "Launch your offline-ready POS, inventory ledger, and supplier network on phone, tablet, or desktop.",
      steps: [
        {
          name: "Create your 14-day free trial workspace",
          text: "Sign up at Daraven and choose your business type, country tax pack, currency, and branches.",
        },
        {
          name: "Import products or connect verified suppliers",
          text: "Upload your CSV/Excel catalog or pick items from verified dropshipping and wholesale suppliers with FIFO/AVCO costing.",
        },
        {
          name: "Sell online or offline and reconcile automatically",
          text: "Ring up cash, card, or QR payments in POS (even offline); stock, X/Z-Readings, and accounting update together.",
        },
      ],
    }),
  ];
}
