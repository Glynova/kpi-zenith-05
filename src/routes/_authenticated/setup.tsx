import { useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { Check, Coffee, Globe2, ShoppingBag, Sparkles, Truck, Wrench } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import {
  ActionBar,
  BackHeader,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { normalizeNewBusinessFlag } from "@/lib/auth-flow-helpers";
import {
  getAllCountryOptions,
  getAllCurrencyOptions,
  getAllTimezoneOptions,
  getCountryEntry,
} from "@/lib/locale-catalog";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { useShopStore, type BusinessTypeOption } from "@/lib/shop-store";
import { UsSalesTaxSetupPanel } from "@/components/tax/us-sales-tax-setup";
import { getCountryPack } from "@/lib/tax/packs";
import { createBlankUsTaxSettings, type UsTenantTaxSettings } from "@/lib/tax/us-sales-tax";
import { saveUsTenantTaxSettings } from "@/lib/tax/us-sales-tax.service";
import type { TaxStatus } from "@/lib/tax/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/setup")({
  validateSearch: (search: Record<string, unknown>): { new?: string } => {
    const cleanNew = normalizeNewBusinessFlag(search.new);
    return cleanNew ? { new: cleanNew } : {};
  },
  component: SetupWizardPage,
});

const BUSINESS_TYPES: { label: BusinessTypeOption; icon: typeof ShoppingBag; tone: string }[] = [
  {
    label: "Store or shop",
    icon: ShoppingBag,
    tone: "bg-secondary text-primary dark:text-blue-300",
  },
  {
    label: "Food or cafe",
    icon: Coffee,
    tone: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  },
  {
    label: "Online seller",
    icon: Globe2,
    tone: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  },
  {
    label: "Service",
    icon: Wrench,
    tone: "bg-pink-50 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300",
  },
  {
    label: "Wholesale",
    icon: Truck,
    tone: "bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-300",
  },
  {
    label: "Other",
    icon: Sparkles,
    tone: "bg-muted text-muted-foreground",
  },
];

export function SetupWizardPage() {
  const routeSearch = useSearch({ strict: false }) as { new?: unknown };
  const isNewBusiness = normalizeNewBusinessFlag(routeSearch?.new) === "1";
  const { loading } = useShopStore();

  if (loading && !isNewBusiness) {
    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-background px-5 py-7 sm:px-8">
        <ShopLoadingState label="Preparing shop setup..." />
      </div>
    );
  }

  return <SetupWizardForm isNewBusiness={isNewBusiness} />;
}

function SetupWizardForm({ isNewBusiness }: { isNewBusiness: boolean }) {
  const navigate = useNavigate();
  const { state, completeOnboardingSetup } = useShopStore();
  const isFreshSetup = isNewBusiness || !state.businessId || !state.onboardingCompleted;

  const countryOptions = useMemo(() => getAllCountryOptions(), []);
  const currencyOptions = useMemo(() => getAllCurrencyOptions(), []);
  const timezoneOptions = useMemo(() => getAllTimezoneOptions(), []);

  const [step, setStep] = useState<1 | 2>(1);
  const [businessType, setBusinessType] = useState<BusinessTypeOption>(
    isFreshSetup ? "Store or shop" : state.businessType,
  );
  const [shopName, setShopName] = useState(isFreshSetup ? "" : state.shopName);
  const [countryIso, setCountryIso] = useState(isFreshSetup ? "" : state.country);
  const [taxStatus, setTaxStatus] = useState<TaxStatus | "">(isFreshSetup ? "" : state.taxStatus);
  const [currencyCode, setCurrencyCode] = useState(isFreshSetup ? "" : state.currencyCode);
  const [timezone, setTimezone] = useState(isFreshSetup ? "" : state.timezone);
  const [city, setCity] = useState(isFreshSetup ? "" : state.city);
  const [usTaxDraft, setUsTaxDraft] = useState<UsTenantTaxSettings>(() =>
    createBlankUsTaxSettings(""),
  );
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);

  const selectedCountry = useMemo(
    () => (countryIso ? getCountryEntry(countryIso) : null),
    [countryIso],
  );
  const activePack = useMemo(
    () => (selectedCountry ? getCountryPack(selectedCountry.packCountryCode) : null),
    [selectedCountry],
  );

  function handleCountryChange(nextIso: string) {
    setCountryIso(nextIso);
    const entry = getCountryEntry(nextIso);
    if (!entry) {
      setTaxStatus("");
      setCurrencyCode("");
      setTimezone("");
      return;
    }
    setCurrencyCode(entry.defaultCurrency);
    setTimezone(entry.defaultTimezone);
    setTaxStatus("");
  }

  async function finishSetup() {
    if (submittingRef.current) return;
    if (!shopName.trim()) {
      toast.error("Please enter your shop name.");
      setStep(1);
      return;
    }
    if (!selectedCountry || !activePack) {
      toast.error("Please select your country.");
      return;
    }
    if (!taxStatus) {
      toast.error("Please select the tax rules that apply to your business.");
      return;
    }
    if (!currencyCode) {
      toast.error("Please select your currency.");
      return;
    }
    if (!timezone) {
      toast.error("Please select your timezone.");
      return;
    }

    submittingRef.current = true;
    setSaving(true);
    try {
      const setupResult = await completeOnboardingSetup({
        businessType,
        shopName: shopName.trim(),
        country: selectedCountry.code,
        countryName: selectedCountry.name,
        packCountryCode: selectedCountry.packCountryCode,
        taxStatus,
        currencyCode,
        timezone,
        city: city.trim() || (selectedCountry.code === "US" ? usTaxDraft.city.trim() : ""),
        multiShop: false,
        createNew: isNewBusiness,
      });
      if (
        selectedCountry.code === "US" &&
        setupResult &&
        "businessId" in setupResult &&
        setupResult.businessId
      ) {
        await saveUsTenantTaxSettings(String(setupResult.businessId), {
          ...usTaxDraft,
          city: usTaxDraft.city || city.trim(),
        });
      }
      const needsTinLater =
        taxStatus === "vat_registered" ||
        taxStatus === "gst_registered" ||
        taxStatus === "sales_tax_registered";
      if (setupResult?.warnings?.length) {
        toast.warning(setupResult.warnings[0]);
      } else {
        toast.success(
          isNewBusiness
            ? needsTinLater
              ? "New business created! Add your Tax ID (TIN) anytime in Settings > Tax."
              : "New business created and ready to go!"
            : needsTinLater
              ? "Your shop is set up! Add your Tax ID (TIN) anytime in Settings > Tax."
              : "Your shop is set up and ready to go!",
        );
      }
      navigate({ to: "/dashboard", replace: true });
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save shop setup."));
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  function advanceToStepTwo() {
    if (!shopName.trim()) {
      toast.error("Please enter your shop name first.");
      return;
    }
    setStep(2);
  }

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-background px-5 py-7 sm:flex sm:flex-col sm:justify-center sm:px-8 sm:py-10">
      <div className="mx-auto w-full min-w-0 max-w-[560px] space-y-5">
        <div className="flex items-center justify-between">
          <BrandIdentity />
          <StatusPill tone="blue">{step} of 2</StatusPill>
        </div>

        <BackHeader
          title={
            step === 1
              ? isNewBusiness
                ? "Create a new business"
                : "Tell us about your shop"
              : "Country, tax rules & currency"
          }
          subtitle={`Step ${step} of 2`}
          onBack={() =>
            step === 2 ? setStep(1) : navigate({ to: state.businessId ? "/dashboard" : "/auth" })
          }
        />

        {/* Progress track */}
        <div className="h-2 w-full overflow-hidden rounded-full bg-card ring-1 ring-border">
          <div
            className="h-full rounded-full bg-primary transition-all duration-300"
            style={{ width: step === 1 ? "50%" : "100%" }}
          />
        </div>

        {step === 1 ? (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              advanceToStepTwo();
            }}
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {BUSINESS_TYPES.map((opt) => {
                const Icon = opt.icon;
                const active = businessType === opt.label;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setBusinessType(opt.label)}
                    className={cn(
                      "relative flex min-w-0 flex-col items-start gap-3 rounded-[22px] bg-card p-4 text-left shadow-xs transition",
                      active ? "ring-2 ring-primary" : "ring-1 ring-border hover:bg-muted/50",
                    )}
                  >
                    {active && (
                      <span className="absolute right-3 top-3 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                        <Check className="size-3" />
                      </span>
                    )}
                    <span className={cn("grid size-11 place-items-center rounded-2xl", opt.tone)}>
                      <Icon className="size-5" />
                    </span>
                    <span className="break-words font-display text-sm font-bold text-foreground">
                      {opt.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border">
              <label htmlFor="setup-shop-name" className="text-sm font-semibold text-foreground">
                Shop name
              </label>
              <input
                id="setup-shop-name"
                type="text"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="Enter your business or shop name"
                className="mt-2 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
              />
            </div>

            <ActionBar>
              <PrimaryButton type="submit" inline>
                Next
              </PrimaryButton>
            </ActionBar>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="space-y-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border">
              <div className="space-y-1.5">
                <label htmlFor="setup-country" className="text-sm font-semibold text-foreground">
                  Country
                </label>
                <select
                  id="setup-country"
                  aria-label="Country"
                  value={countryIso}
                  onChange={(e) => handleCountryChange(e.target.value)}
                  className="h-12 w-full rounded-2xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                >
                  <option value="">Select your country</option>
                  {countryOptions.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {selectedCountry && activePack && (
                  <span className="block text-xs text-muted-foreground">
                    {selectedCountry.packCountryCode === "XX"
                      ? `${selectedCountry.name} · Generic VAT / GST rules`
                      : `${selectedCountry.name} · ${activePack.countryName} (${activePack.authorityName}) rules`}
                  </span>
                )}
                <span className="block text-xs text-muted-foreground">
                  Also pre-fills your default legal entity &amp; payroll country.
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="setup-currency" className="text-sm font-semibold text-foreground">
                    Currency
                  </label>
                  <select
                    id="setup-currency"
                    aria-label="Currency"
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    className="h-12 w-full rounded-2xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                  >
                    <option value="">Select currency</option>
                    {currencyOptions.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="setup-timezone" className="text-sm font-semibold text-foreground">
                    Timezone
                  </label>
                  <select
                    id="setup-timezone"
                    aria-label="Timezone"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="h-12 w-full rounded-2xl border border-border bg-input-bg px-3.5 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                  >
                    <option value="">Select timezone</option>
                    {timezoneOptions.map((tz) => (
                      <option key={tz.id} value={tz.id}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="setup-city" className="text-sm font-semibold text-foreground">
                  City
                </label>
                <input
                  id="setup-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Enter your city (optional)"
                  className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                />
              </div>
            </div>

            <div className="rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border">
              <h2 className="text-sm font-semibold text-foreground">
                What tax rules apply to your business?
              </h2>
              <span className="mt-1 block text-xs text-muted-foreground">
                {activePack && selectedCountry
                  ? selectedCountry.packCountryCode === "XX"
                    ? `${selectedCountry.name} tax rules`
                    : `${activePack.countryName} tax rules`
                  : "Select country first"}
              </span>

              {activePack && (
                <div className="mt-3 space-y-2.5">
                  {activePack.statuses.map((opt) => {
                    const selected = taxStatus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setTaxStatus(opt.value)}
                        className={cn(
                          "flex w-full items-start justify-between gap-3 rounded-2xl px-4 py-3 text-left transition",
                          selected
                            ? "bg-primary/10 ring-2 ring-primary text-foreground"
                            : "bg-muted/60 text-foreground ring-1 ring-border hover:bg-muted",
                        )}
                      >
                        <div className="min-w-0">
                          <span className="block text-sm font-semibold">{opt.label}</span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {opt.helpText}
                          </span>
                        </div>
                        {selected && (
                          <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                            <Check className="size-3" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {selectedCountry?.code === "US" && taxStatus === "sales_tax_registered" && (
              <div className="rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border">
                <UsSalesTaxSetupPanel
                  compact
                  value={usTaxDraft}
                  onChange={setUsTaxDraft}
                  disabled={saving}
                />
              </div>
            )}

            <ActionBar>
              <PrimaryButton inline disabled={saving} onClick={finishSetup}>
                {saving ? "Saving shop..." : "Finish setup"}
              </PrimaryButton>
            </ActionBar>
          </div>
        )}
      </div>
    </div>
  );
}
