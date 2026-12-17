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
      "Daraven All Access costs $20 USD per month after a 14-day free trial, with unlimited users, unlimited stores, and all 24 ERP, POS, inventory, accounting, and supplier modules included. Multi-year billing terms save 10% to 20%.",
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
    question: "Can Daraven handle sari-sari stores, cafes, hardware, and multi-branch PH shops?",
    answer:
      "Yes. Every business gets multi-warehouse transfers, FIFO or Average Costing, barcode printing, batch expiration alerts, serial tracking for electronics/appliances, BOM/made-from recipes for food service, and offline mobile/tablet POS with PayMongo QR Ph, GCash, Maya, card, and cash.",
  },
  {
    question: "How much is Daraven in Philippine Pesos (PHP)?",
    answer:
      "Daraven All Access is $20/month USD and converts transparently to live PHP rates at checkout via PayMongo QR Ph, card, or PayPal, starting with a full 14-day free trial and zero per-user or per-branch fees.",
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
    daraven: "FIFO/AVCO costing, batch expiry alerts, serial numbers & BOM",
    typicalStack: "Basic SKU count only; spreadsheets for expiry & recipes",
  },
  {
    capability: "Tax & Accounting",
    daraven: "Automated GL ledger, X/Z-Readings, BIR CAS & global VAT/GST",
    typicalStack: "Manual CSV exports and external bookkeeping tools",
  },
  {
    capability: "Supply Chain & Sourcing",
    daraven: "Verified supplier catalog, POs & auto-routed dropshipping",
    typicalStack: "Separate sourcing apps with manual stock updates",
  },
  {
    capability: "Pricing Structure",
    daraven: "$20/mo All Access · Unlimited users, registers & locations",
    typicalStack: "Per-register, per-user, and module upsells ($100–$300+/mo)",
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
      "Daraven unites POS, multi-location inventory (FIFO/AVCO, expiry, serials), automated accounting, BIR CAS & global tax packs, and verified suppliers in one offline-ready platform.",
    publisher: { "@id": `${origin}/#organization` },
    ...(options?.areaServed ? { areaServed: options.areaServed } : {}),
    featureList: options?.featureList ?? [
      "Offline-ready Point of Sale with IndexedDB queue sync",
      "Multi-location Inventory Management with FIFO and Average Costing",
      "Batch Expiration Tracker and Serial Number Inventory Tracking",
      "Made-From Recipes, Bill of Materials, and Shop Add-On Groups",
      "Automated Double-Entry Accounting, Payables, Receivables, and Cash Flow",
      "Philippine BIR CAS Sales Journal, X/Z-Readings, E-Journal, and EWT/CWT Form 2307",
      "Global VAT/GST Country Tax Packs (PH, SG, US, XX)",
      "Verified Supplier Network and Dropshipping Order Routing",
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
