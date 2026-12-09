import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ShoppingBag, Coffee, Globe2, Wrench, Truck, Sparkles, Check } from "lucide-react";
import { toast } from "sonner";

import { BrandIdentity } from "@/components/brand-logo";
import { ActionBar, BackHeader, PrimaryButton, StatusPill } from "@/components/shop-ui";
import { useShopStore, type BusinessTypeOption } from "@/lib/shop-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/setup")({
  validateSearch: (search: Record<string, unknown>): { new?: string } => ({
    new: search.new === "1" || search.new === "true" || search.new === true ? "1" : undefined,
  }),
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
  const navigate = useNavigate();
  const { new: isNewFlag } = Route.useSearch();
  const isNewBusiness = isNewFlag === "1";
  const { state, completeOnboardingSetup } = useShopStore();
  const [step, setStep] = useState<1 | 2>(1);
  const [businessType, setBusinessType] = useState<BusinessTypeOption>(
    isNewBusiness ? "Store or shop" : state.businessType,
  );
  const [shopName, setShopName] = useState(isNewBusiness ? "" : state.shopName);
  const [vatRegistered, setVatRegistered] = useState(isNewBusiness ? false : state.vatRegistered);
  const [city, setCity] = useState(isNewBusiness ? "" : state.city);
  const [saving, setSaving] = useState(false);

  async function finishSetup() {
    if (!shopName.trim()) {
      toast.error("Please enter your shop name.");
      setStep(1);
      return;
    }
    setSaving(true);
    try {
      await completeOnboardingSetup({
        businessType,
        shopName: shopName.trim(),
        vatRegistered,
        city: city.trim(),
        multiShop: false,
        createNew: isNewBusiness,
      });
      toast.success(isNewBusiness ? "New business created!" : "Your shop is set up!");
      navigate({ to: isNewBusiness ? "/dashboard" : "/tour" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save shop setup.");
    } finally {
      setSaving(false);
    }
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
              : "A few more details"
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
          <div className="space-y-5">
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
              <label className="text-sm font-semibold text-foreground">Shop name</label>
              <input
                type="text"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="Enter your business or shop name"
                className="mt-2 h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
              />
            </div>

            <ActionBar>
              <PrimaryButton
                inline
                onClick={() => {
                  if (!shopName.trim()) {
                    toast.error("Please enter your shop name first.");
                    return;
                  }
                  setStep(2);
                }}
              >
                Next
              </PrimaryButton>
            </ActionBar>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border">
              <p className="text-sm font-semibold text-foreground">Do you charge VAT?</p>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {[
                  { val: true, label: "Yes, VAT registered" },
                  { val: false, label: "No, non-VAT" },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setVatRegistered(opt.val)}
                    className={cn(
                      "h-12 rounded-2xl px-3 text-sm font-semibold transition",
                      vatRegistered === opt.val
                        ? "bg-pill-active text-pill-active-foreground"
                        : "bg-muted text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 rounded-[24px] bg-card p-5 shadow-xs ring-1 ring-border sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-foreground">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Enter your city"
                  className="h-12 w-full rounded-2xl border border-border bg-input-bg px-4 text-[15px] text-foreground focus:border-primary focus:bg-card focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-semibold text-foreground">Currency</label>
                <div className="flex h-12 items-center rounded-2xl border border-border bg-muted px-4 text-[15px] font-semibold text-foreground">
                  {state.currency} {state.currencyCode}
                </div>
              </div>
            </div>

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
