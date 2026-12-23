import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, FileSpreadsheet, Globe, ShieldCheck } from "lucide-react";

import {
  PublicFooter,
  PublicNavbar,
  usePublicAuthSession,
} from "@/components/landing/public-chrome";
import { OfficialRegistrationSeals, PaymentMethodBadges } from "@/components/landing/trust-assets";
import {
  buildBreadcrumbSchema,
  buildFaqPageSchema,
  buildOrganizationSchema,
  buildPublicPageHead,
  buildSoftwareApplicationSchema,
} from "@/lib/seo";

type TaxRegionKey = "us" | "eu-uk" | "sg-au-nz" | "ph" | "custom";

type TaxRegionProfile = {
  key: TaxRegionKey;
  label: string;
  framework: string;
  currency: string;
  summary: string;
  features: readonly string[];
  sampleColumns: readonly string[];
  receiptNote: string;
};

const TAX_REGIONS: readonly TaxRegionProfile[] = [
  {
    key: "us",
    label: "United States",
    framework: "US State & Local Sales Tax",
    currency: "USD ($)",
    summary:
      "Configure destination or origin sales tax rates per store and category, manage resale/tax-exempt buyers, and export state-by-state tax and 1099 vendor summaries.",
    features: [
      "Tax-exclusive checkout pricing by default",
      "Resale & tax-exempt customer certificates",
      "State-level tax liability and 1099 vendor exports",
      "Immutable receipt & refund audit history",
    ],
    sampleColumns: ["Invoice #", "State", "Taxable Sales", "Exempt Sales", "Sales Tax Due"],
    receiptNote: "Displays itemized sales tax rate, amount, and buyer exemption ID when applied.",
  },
  {
    key: "eu-uk",
    label: "EU & UK",
    framework: "EU & UK VAT Framework",
    currency: "EUR (€) / GBP (£)",
    summary:
      "Support standard, reduced, zero-rated, and exempt VAT rates with inclusive or exclusive shelf pricing, buyer VAT registration numbers, and exportable period journals.",
    features: [
      "Multi-rate VAT (standard, reduced, zero-rated, exempt)",
      "Tax-inclusive retail display with net VAT extraction",
      "Seller & customer VAT ID capture on invoices",
      "Exportable input vs output VAT summaries",
    ],
    sampleColumns: ["Document #", "Buyer VAT ID", "Net Value", "VAT Rate", "Output VAT"],
    receiptNote:
      "Prints VAT breakdown by rate plus seller VAT number on every invoice and receipt.",
  },
  {
    key: "sg-au-nz",
    label: "SG / AU / NZ",
    framework: "GST (Singapore, Australia & NZ)",
    currency: "SGD / AUD / NZD",
    summary:
      "Handle GST-registered and non-registered businesses with clear output tax on sales, input tax credits on supplier bills, and period filing summaries ready for accountants.",
    features: [
      "Inclusive or exclusive GST line-level calculation",
      "UEN / ABN / GST registration number disclosures",
      "Separate taxable, zero-rated, and exempt baskets",
      "Formula-safe CSV summaries for GST filings",
    ],
    sampleColumns: ["Tax Invoice #", "Supply Type", "Net Amount", "GST Amount", "Total Gross"],
    receiptNote: "Outputs GST-compliant tax invoice headings, registration IDs, and tax totals.",
  },
  {
    key: "ph",
    label: "Philippines",
    framework: "BIR CAS-Ready & X/Z Readings",
    currency: "PHP (₱)",
    summary:
      "Built-in Philippine pack covering 12% VAT, Non-VAT (3% percentage tax or 8% option), SC/PWD 20% statutory discounts, PTU/MIN receipt footers, X/Z readings, E-Journal tapes, RELIEF .DAT exports, and Form 2307 EWT/CWT.",
    features: [
      "Sequential X-Readings & locked daily Z-Readings",
      "BIR CAS-style sales journals & E-Journal audit tapes",
      "SC/PWD statutory discounts with VAT reclassification",
      "Form 2307 EWT/CWT tracking and .DAT exports",
    ],
    sampleColumns: ["Invoice #", "VATable Sales", "VAT-Exempt", "12% VAT", "SC/PWD Disc."],
    receiptNote:
      "Supports user-configured PTU, MIN, supplier accreditation, and frozen historical tax snapshots.",
  },
  {
    key: "custom",
    label: "Custom Global",
    framework: "Configurable VAT / GST Rules",
    currency: "Any ISO currency",
    summary:
      "Operating in emerging markets or multi-entity jurisdictions? Define custom tax codes, inclusive/exclusive behaviors, multi-tier overrides, and localized invoice labels without waiting on a vendor release.",
    features: [
      "3-layer override: item > customer > business > country",
      "Custom tax code labels and decimal precision",
      "All ISO currencies and IANA store timezones",
      "Frozen document tax snapshots on every sale",
    ],
    sampleColumns: ["Ref #", "Tax Code", "Taxable Base", "Tax Amount", "Gross Total"],
    receiptNote: "Fully customizable invoice titles, tax ID labels, and legal footer disclosures.",
  },
];

const TAX_FAQS = [
  {
    question: "What happens to old receipts when my tax rate changes?",
    answer:
      "Daraven freezes tax snapshots on every completed sale and invoice so reprints, emails, and historical journals always preserve the exact rate and breakdown applied on the sale date.",
  },
  {
    question: "Are CSV and tax exports safe to open in Excel or Google Sheets?",
    answer:
      "Yes. All CSV and .DAT exports neutralize formula-leading text cells automatically so untrusted customer or vendor names cannot execute as spreadsheet formulas.",
  },
  {
    question: "Can one account manage stores in different countries?",
    answer:
      "Yes. Each business workspace configures its own country tax pack, currency, timezone, receipt format, and sequential numbering independently.",
  },
] as const;

export const Route = createFileRoute("/global-tax-compliance")({
  head: () =>
    buildPublicPageHead({
      title: "Global Tax, VAT, GST & Audit Readiness — Daraven",
      description:
        "Interactive multi-country tax engine covering US Sales Tax, EU/UK VAT, SG/AU/NZ GST, Philippine BIR CAS journals & X/Z readings, plus custom global rules.",
      path: "/global-tax-compliance",
      keywords:
        "global tax compliance POS, VAT GST ERP software, US sales tax POS, BIR CAS X Z reading, audit trail accounting, multi-currency tax engine",
      structuredData: [
        buildOrganizationSchema(),
        buildSoftwareApplicationSchema(undefined, {
          name: "Daraven Global Tax & Compliance Engine",
          urlPath: "/global-tax-compliance",
          description:
            "Configurable multi-country tax compliance covering US Sales Tax, EU/UK VAT, SG/AU/NZ GST, Philippine BIR CAS, and custom global VAT/GST rules with audit trails.",
        }),
        buildFaqPageSchema(TAX_FAQS),
        buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Global Tax & Compliance", path: "/global-tax-compliance" },
        ]),
      ],
    }),
  component: GlobalTaxCompliancePage,
});

function GlobalTaxCompliancePage() {
  const { signedInEmail, openingWorkspace, handleOpenWorkspace } = usePublicAuthSession();
  const [selectedKey, setSelectedKey] = useState<TaxRegionKey>("us");
  const activeRegion = TAX_REGIONS.find((r) => r.key === selectedKey) ?? TAX_REGIONS[0];

  return (
    <div className="public-jakarta daraven-landing min-h-dvh w-full overflow-x-clip">
      <PublicNavbar
        signedInEmail={signedInEmail}
        openingWorkspace={openingWorkspace}
        onOpenWorkspace={() => void handleOpenWorkspace()}
        faqHref="#tax-faq"
      />

      <main>
        <section className="dl-hero-bg border-b border-[var(--dl-line)] py-12 sm:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="max-w-[46em]">
              <p className="m-0 mb-3 text-xs font-semibold text-[var(--dl-sky)]">
                Solutions · Multi-Country Tax, VAT &amp; Audit Readiness
              </p>
              <h1 className="m-0 mb-4 text-[2rem] font-semibold leading-[1.12] tracking-[-0.025em] text-[var(--dl-text)] md:text-[3rem]">
                Local tax rules and audit trails built into every receipt
              </h1>
              <p className="m-0 mb-7 text-base leading-relaxed text-[var(--dl-mute)]">
                Designed for international merchants and accountants verifying compliance. Select a
                region below to inspect supported tax frameworks, journal formats, and receipt
                disclosures.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <Link
                  to="/auth"
                  search={{ mode: "signup" }}
                  className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg px-6 py-3 text-sm font-semibold transition-transform sm:w-auto"
                >
                  <span>Test Tax &amp; Reporting Modules Free</span>
                  <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
                </Link>
                <Link
                  to="/inventory-management-software-philippines"
                  className="inline-flex min-h-[46px] w-full items-center justify-center rounded-lg border border-[var(--dl-line-strong)] bg-[var(--dl-surface)] px-6 py-3 text-sm font-semibold text-[var(--dl-text)] transition-colors hover:border-[var(--dl-sky)] sm:w-auto"
                >
                  View PH BIR CAS Guide
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Region Selector */}
        <section className="bg-[var(--dl-bg)] py-12 sm:py-16 md:py-20">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <h2 className="m-0 mb-2.5 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              Interactive regional tax framework explorer
            </h2>
            <p className="m-0 mb-6 max-w-[42em] text-base text-[var(--dl-mute)]">
              Pick a country or tax framework to see how Daraven configures tax math, journals, and
              exports automatically.
            </p>

            <div
              role="tablist"
              aria-label="Tax regions"
              className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
            >
              {TAX_REGIONS.map((region) => {
                const active = region.key === selectedKey;
                return (
                  <button
                    key={region.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedKey(region.key)}
                    className={`min-h-[44px] shrink-0 cursor-pointer whitespace-nowrap rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                      active
                        ? "border-[var(--dl-blue)] bg-[var(--dl-blue)] text-white"
                        : "border-[var(--dl-line)] bg-[var(--dl-surface)] text-[var(--dl-mute)] hover:border-[var(--dl-sky)] hover:text-[var(--dl-text)]"
                    }`}
                  >
                    {region.label}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              aria-live="polite"
              className="dl-card-bg rounded-2xl border border-[var(--dl-line)] p-5 sm:p-8"
            >
              <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr]">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--dl-mute)]">
                    <span className="font-semibold text-[var(--dl-sky)]">
                      {activeRegion.framework}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Default currency: {activeRegion.currency}</span>
                  </div>
                  <h3 className="m-0 mt-2 text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                    {activeRegion.label}
                  </h3>
                  <p className="m-0 mt-2.5 text-base leading-relaxed text-[var(--dl-mute)]">
                    {activeRegion.summary}
                  </p>
                  <ul className="m-0 mt-5 grid list-none gap-2.5 p-0">
                    {activeRegion.features.map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-2.5 text-sm text-[var(--dl-text)]"
                      >
                        <CheckCircle2
                          className="mt-0.5 size-4 shrink-0 text-[var(--dl-sky)]"
                          aria-hidden="true"
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="flex flex-col justify-between gap-4 rounded-xl border border-[var(--dl-line)] bg-[var(--dl-bg-alt)] p-5">
                  <div>
                    <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[var(--dl-text)]">
                      <FileSpreadsheet className="size-4 text-[var(--dl-sky)]" aria-hidden="true" />
                      <span>Sample tax journal columns</span>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-[var(--dl-line)] bg-[var(--dl-surface)]">
                      <table className="w-full min-w-[420px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--dl-line)] bg-[var(--dl-bg)]/60 text-[var(--dl-mute)]">
                            {activeRegion.sampleColumns.map((col) => (
                              <th
                                key={col}
                                scope="col"
                                className="whitespace-nowrap px-3 py-2.5 font-semibold"
                              >
                                {col}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            {activeRegion.sampleColumns.map((col, idx) => (
                              <td
                                key={col}
                                className="tabular-nums whitespace-nowrap px-3 py-2.5 text-[var(--dl-mute)]"
                              >
                                {idx === 0 ? "INV-001042" : "Auto"}
                              </td>
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <p className="m-0 border-t border-[var(--dl-line)] pt-3.5 text-xs leading-relaxed text-[var(--dl-mute)]">
                    <strong className="text-[var(--dl-text)]">Receipt behavior: </strong>
                    {activeRegion.receiptNote}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Audit Trails & Verified Registration */}
        <section className="bg-[var(--dl-bg-alt)] py-12 sm:py-16">
          <div className="mx-auto max-w-[1180px] space-y-8 px-4 sm:px-7">
            <div className="grid gap-4 md:grid-cols-3">
              {[
                {
                  icon: ShieldCheck,
                  title: "Append-only audit logs",
                  body: "Every price override, void, refund, print event, export, and permission change records actor ID, timestamp, and before/after values.",
                },
                {
                  icon: FileSpreadsheet,
                  title: "Formula-safe CSV & .DAT exports",
                  body: "Export clean tax journals, AP/AR schedules, and statutory files neutralized against spreadsheet formula injection.",
                },
                {
                  icon: Globe,
                  title: "Frozen historical snapshots",
                  body: "Past sales and invoices keep the exact currency, tax status, and rate applied at checkout even if settings change later.",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5"
                  >
                    <Icon className="size-5 text-[var(--dl-sky)]" aria-hidden="true" />
                    <h3 className="m-0 mt-3 text-xl font-semibold text-[var(--dl-text)] md:text-2xl">
                      {item.title}
                    </h3>
                    <p className="m-0 mt-1.5 text-base leading-relaxed text-[var(--dl-mute)]">
                      {item.body}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="rounded-2xl border border-[var(--dl-line)] bg-[var(--dl-surface)] p-5 sm:p-7">
              <OfficialRegistrationSeals heading="Verified Operating Entity Registrations & Permits" />
              <p className="m-0 mt-3 text-xs leading-relaxed text-[var(--dl-mute)]">
                Displayed logos identify the Philippine agencies where Daraven&rsquo;s operating
                entity (Glynova Website Application Services, Davao City) holds business and tax
                registrations. Regional tax presets remain configurable per merchant jurisdiction.
              </p>
            </div>
          </div>
        </section>

        <section id="tax-faq" className="bg-[var(--dl-bg)] py-12 sm:py-16">
          <div className="mx-auto max-w-[820px] px-4 sm:px-7">
            <h2 className="m-0 mb-4 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
              Tax &amp; Compliance FAQs
            </h2>
            {TAX_FAQS.map((item) => (
              <details key={item.question} className="border-b border-[var(--dl-line)] py-4">
                <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-[var(--dl-text)]">
                  <span>{item.question}</span>
                </summary>
                <p className="m-0 mt-2.5 text-base leading-relaxed text-[var(--dl-mute)]">
                  {item.answer}
                </p>
              </details>
            ))}
          </div>
        </section>

        <section className="bg-[var(--dl-bg)] pb-14 pt-4 sm:pb-16">
          <div className="mx-auto max-w-[1180px] px-4 sm:px-7">
            <div className="dl-end-bg rounded-2xl border border-[var(--dl-line)] px-5 py-10 text-center sm:px-6 sm:py-14">
              <h2 className="m-0 mb-3 text-[1.5rem] font-semibold leading-[1.2] text-[var(--dl-text)] md:text-[2.25rem]">
                Audit-ready books from your very first sale
              </h2>
              <p className="mx-auto mb-6 max-w-[36em] text-base text-[var(--dl-mute)]">
                Test tax packs, receipt snapshots, journals, and export templates free for 14 days.
              </p>
              <Link
                to="/auth"
                search={{ mode: "signup" }}
                className="dl-btn-pri inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg px-7 py-3 text-sm font-semibold transition-transform sm:w-auto"
              >
                <span>Test Tax &amp; Reporting Modules Free</span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </Link>
              <div className="mt-5">
                <PaymentMethodBadges compact />
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
