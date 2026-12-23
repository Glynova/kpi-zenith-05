import { useState } from "react";
import {
  Building2,
  Coffee,
  Cross,
  Layers,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  WifiOff,
  Wrench,
  Globe,
  Users,
} from "lucide-react";

/** Verifiable product capabilities replacing unverified vanity counters. */
export function CapabilityTrustBar() {
  const items = [
    {
      icon: WifiOff,
      title: "100% Offline-First PWA",
      detail: "IndexedDB queue with automatic sync on reconnect",
    },
    {
      icon: Layers,
      title: "Real-Time FIFO & AVCO Costing",
      detail: "Automatic inventory valuation layers on every movement",
    },
    {
      icon: Globe,
      title: "Multi-Currency & Regional Tax Engine",
      detail: "Configurable VAT, GST, sales tax, and receipt rules",
    },
    {
      icon: Users,
      title: "Unlimited Users, Registers & Locations",
      detail: "One flat subscription with zero per-seat surcharges",
    },
  ] as const;

  return (
    <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
      <div className="grid grid-cols-1 gap-5 border-y border-[var(--dl-line)] py-7 sm:grid-cols-2 sm:py-9 lg:grid-cols-4">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-sky)]">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="m-0 text-sm font-semibold leading-snug text-[var(--dl-text)]">
                  {item.title}
                </p>
                <p className="m-0 mt-1 text-xs leading-relaxed text-[var(--dl-mute)]">
                  {item.detail}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Inline SVG international payment method badges for checkout confidence. */
export function PaymentMethodBadges({ compact = false }: { compact?: boolean }) {
  const badgeClass = compact
    ? "inline-flex h-7 items-center justify-center rounded border border-[var(--dl-line)] bg-white px-2 text-[#0f172a]"
    : "inline-flex h-8 items-center justify-center rounded-md border border-[var(--dl-line)] bg-white px-2.5 text-[#0f172a]";

  return (
    <div
      aria-label="Accepted payment methods"
      className="flex flex-wrap items-center justify-center gap-2"
    >
      {/* Visa */}
      <span className={badgeClass} title="Visa">
        <svg viewBox="0 0 48 16" className="h-3.5 w-auto" role="img" aria-label="Visa">
          <text
            x="2"
            y="13"
            fontFamily="'Plus Jakarta Sans', 'Montserrat', sans-serif"
            fontWeight="700"
            fontStyle="italic"
            fontSize="14"
            letterSpacing="-0.5"
            fill="#1A1F71"
          >
            VISA
          </text>
        </svg>
      </span>

      {/* Mastercard */}
      <span className={badgeClass} title="Mastercard">
        <svg viewBox="0 0 36 22" className="h-4 w-auto" role="img" aria-label="Mastercard">
          <circle cx="13" cy="11" r="8" fill="#EB001B" />
          <circle cx="23" cy="11" r="8" fill="#F79E1B" fillOpacity="0.92" />
          <path d="M18 4.8a8 8 0 0 1 0 12.4 8 8 0 0 1 0-12.4Z" fill="#FF5F00" />
        </svg>
      </span>

      {/* American Express */}
      <span className={`${badgeClass} !border-[#016FD0] !bg-[#016FD0]`} title="American Express">
        <svg viewBox="0 0 54 16" className="h-3.5 w-auto" role="img" aria-label="American Express">
          <text
            x="27"
            y="12"
            textAnchor="middle"
            fontFamily="'Plus Jakarta Sans', 'Montserrat', sans-serif"
            fontWeight="700"
            fontSize="9.5"
            letterSpacing="0.4"
            fill="#FFFFFF"
          >
            AMEX
          </text>
        </svg>
      </span>

      {/* Apple Pay */}
      <span className={badgeClass} title="Apple Pay">
        <svg viewBox="0 0 58 18" className="h-3.5 w-auto" role="img" aria-label="Apple Pay">
          <path
            d="M11.6 9.3c0-1.9 1.5-2.8 1.6-2.8-.9-1.3-2.2-1.4-2.7-1.5-1.1-.1-2.2.7-2.8.7-.6 0-1.5-.7-2.4-.6-1.2 0-2.4.7-3 1.8-1.3 2.3-.3 5.6.9 7.4.6.9 1.3 1.9 2.3 1.8.9 0 1.3-.6 2.4-.6 1.1 0 1.4.6 2.4.6 1 0 1.6-.9 2.2-1.8.7-1 1-2 1-2.1 0-.1-1.9-.7-1.9-2.9ZM9.7 3.7c.5-.6.9-1.5.8-2.3-.8 0-1.7.5-2.2 1.1-.5.6-.9 1.5-.8 2.3.8.1 1.7-.4 2.2-1.1Z"
            fill="#000000"
          />
          <text
            x="20"
            y="13.5"
            fontFamily="'Plus Jakarta Sans', 'Montserrat', sans-serif"
            fontWeight="700"
            fontSize="12"
            letterSpacing="-0.2"
            fill="#000000"
          >
            Pay
          </text>
        </svg>
      </span>

      {/* Google Pay */}
      <span className={badgeClass} title="Google Pay">
        <svg viewBox="0 0 54 18" className="h-3.5 w-auto" role="img" aria-label="Google Pay">
          <text
            x="4"
            y="13.5"
            fontFamily="'Plus Jakarta Sans', 'Montserrat', sans-serif"
            fontWeight="700"
            fontSize="12"
            fill="#4285F4"
          >
            G
          </text>
          <text
            x="16"
            y="13.5"
            fontFamily="'Plus Jakarta Sans', 'Montserrat', sans-serif"
            fontWeight="600"
            fontSize="11.5"
            fill="#3C4043"
          >
            Pay
          </text>
        </svg>
      </span>

      {/* PayPal */}
      <span className={badgeClass} title="PayPal">
        <svg viewBox="0 0 58 18" className="h-3.5 w-auto" role="img" aria-label="PayPal">
          <text
            x="2"
            y="13.5"
            fontFamily="'Plus Jakarta Sans', 'Montserrat', sans-serif"
            fontWeight="700"
            fontStyle="italic"
            fontSize="12"
            fill="#003087"
          >
            Pay
          </text>
          <text
            x="26"
            y="13.5"
            fontFamily="'Plus Jakarta Sans', 'Montserrat', sans-serif"
            fontWeight="700"
            fontStyle="italic"
            fontSize="12"
            fill="#0079C1"
          >
            Pal
          </text>
        </svg>
      </span>
    </div>
  );
}

const MERCHANT_CATEGORIES = [
  {
    icon: Store,
    name: "Retail & Mini-Marts",
    detail: "Fast barcode checkout, offline queues, and multi-branch restocking",
  },
  {
    icon: Coffee,
    name: "Cafes & Food Service",
    detail: "Recipe/BOM deduction, table orders, modifiers, and kitchen notes",
  },
  {
    icon: Cross,
    name: "Pharmacies & Health",
    detail: "Batch and lot expiry alerts with FEFO stock awareness",
  },
  {
    icon: Wrench,
    name: "Hardware & Auto Supply",
    detail: "Unit conversions, serial tracking, and supplier purchase orders",
  },
  {
    icon: ShoppingBag,
    name: "Apparel & Specialty",
    detail: "Size/color variants, bundle pricing, promos, and loyalty credits",
  },
  {
    icon: Truck,
    name: "Wholesale & Distribution",
    detail: "Warehouse transfers, AP/AR aging, and automated GL posting",
  },
] as const;

/** Neutral merchant business-type showcase until verified partner logos are supplied. */
export function MerchantCategoryGrid() {
  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
      {MERCHANT_CATEGORIES.map((category) => {
        const Icon = category.icon;
        return (
          <div
            key={category.name}
            className="flex items-start gap-3.5 rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-4 sm:p-5"
          >
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] text-[var(--dl-sky)]">
              <Icon className="size-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="m-0 text-sm font-semibold text-[var(--dl-text)] sm:text-[15px]">
                {category.name}
              </h3>
              <p className="m-0 mt-1 text-xs leading-relaxed text-[var(--dl-mute)] sm:text-[13px]">
                {category.detail}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

type RegistrationSeal = {
  id: string;
  agency: string;
  shortLabel: string;
  description: string;
  src: string;
  alt: string;
  imageClassName: string;
};

const OFFICIAL_SEALS: readonly RegistrationSeal[] = [
  {
    id: "dti",
    agency: "Department of Trade and Industry",
    shortLabel: "DTI Philippines",
    description: "Business Name Registration",
    src: "/assets/aistudio/DTI_PH_new_logo.svg_15611b3e.webp",
    alt: "Official DTI Philippines logo",
    imageClassName: "h-9 w-auto max-w-[78px] object-contain",
  },
  {
    id: "davao-city",
    agency: "City Government of Davao",
    shortLabel: "City of Davao",
    description: "Local Business Permit",
    src: "/assets/aistudio/Davao_City_Ph_official_seal_f61f4952.png",
    alt: "Official seal of the City of Davao, Philippines",
    imageClassName: "h-10 w-10 object-contain",
  },
  {
    id: "bir",
    agency: "Bureau of Internal Revenue",
    shortLabel: "BIR Philippines",
    description: "Tax Registration",
    src: "/assets/aistudio/Logo_of_the_Bureau_of_Internal_Revenue_942c401c.png",
    alt: "Official seal of the Bureau of Internal Revenue, Philippines",
    imageClassName: "h-10 w-10 object-contain",
  },
];

function SealBadgeCard({ seal }: { seal: RegistrationSeal }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] px-3.5 py-2.5">
      {/* Official agency mark wrapped inside a crisp neutral white plate with SVG verification corner */}
      <div className="relative flex h-12 w-16 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5">
        {failed ? (
          <Building2 className="size-5 text-slate-600" aria-hidden="true" />
        ) : (
          <img
            src={seal.src}
            alt={seal.alt}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setFailed(true)}
            className={seal.imageClassName}
          />
        )}
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 size-4 rounded-full bg-white text-[#0a6cff]"
        >
          <circle cx="8" cy="8" r="7" fill="#0a6cff" />
          <path
            d="M4.8 8.1 7 10.3l4.3-4.6"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="min-w-0">
        <p className="m-0 truncate text-xs font-semibold text-[var(--dl-text)]">
          {seal.shortLabel}
        </p>
        <p className="m-0 truncate text-[11px] text-[var(--dl-mute)]">{seal.description}</p>
      </div>
    </div>
  );
}

/** Official DTI, City of Davao, and BIR registration seals rendered directly from attached assets. */
export function OfficialRegistrationSeals({
  heading = "Registered Operating Entity & Business Permits",
  compact = false,
}: {
  heading?: string;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "space-y-2.5" : "space-y-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--dl-text)]">
          <ShieldCheck className="size-4 shrink-0 text-[var(--dl-sky)]" aria-hidden="true" />
          <span>{heading}</span>
        </div>
        <span className="text-[11px] text-[var(--dl-mute)]">
          Glynova Website Application Services · Davao City, Philippines
        </span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {OFFICIAL_SEALS.map((seal) => (
          <SealBadgeCard key={seal.id} seal={seal} />
        ))}
      </div>
    </div>
  );
}
