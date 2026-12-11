import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getAllCountryOptions,
  getAllCurrencyOptions,
  getAllTimezoneOptions,
  getCountryEntry,
} from "@/lib/locale-catalog";
import { adminSetUpUserBusiness } from "@/lib/platform-admin.functions";
import { extractErrorMessage } from "@/lib/setup-helpers";
import { mapLabelToBusinessType, type BusinessTypeOption } from "@/lib/shop-store";
import { getCountryPack } from "@/lib/tax/packs";
import type { CountryCode, TaxStatus } from "@/lib/tax/types";
import { cn } from "@/lib/utils";

export type AdminUserOption = {
  id: string;
  full_name?: string | null;
  email?: string | null;
};

export type AdminBusinessSetupTarget = {
  id: string;
  name: string;
  type?: string | null;
  country?: string | null;
  currency?: string | null;
  timezone?: string | null;
  address?: string | null;
  owner_user_id?: string | null;
  onboarding_completed?: boolean;
};

const BUSINESS_TYPE_OPTIONS: BusinessTypeOption[] = [
  "Store or shop",
  "Food or cafe",
  "Online seller",
  "Service",
  "Wholesale",
  "Other",
];

function dbTypeToOption(dbType?: string | null): BusinessTypeOption {
  const t = String(dbType ?? "").toLowerCase();
  if (t === "restaurant" || t === "food" || t === "cafe") return "Food or cafe";
  if (t === "ecommerce" || t === "online") return "Online seller";
  if (t === "services" || t === "service") return "Service";
  if (t === "wholesale" || t === "distribution") return "Wholesale";
  if (t === "retail") return "Store or shop";
  return t ? "Store or shop" : "Store or shop";
}

function defaultTaxStatusForPack(packCode: CountryCode): TaxStatus {
  const pack = getCountryPack(packCode);
  return (pack.statuses[0]?.value ?? "non_vat") as TaxStatus;
}

export function AdminBusinessSetupDialog({
  open,
  onOpenChange,
  users,
  initialTargetUserId,
  existingBusiness,
  onCompleted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  users: AdminUserOption[];
  initialTargetUserId?: string | null;
  existingBusiness?: AdminBusinessSetupTarget | null;
  onCompleted?: () => void;
}) {
  const queryClient = useQueryClient();
  const countryOptions = useMemo(() => getAllCountryOptions(), []);
  const currencyOptions = useMemo(() => getAllCurrencyOptions(), []);
  const timezoneOptions = useMemo(() => getAllTimezoneOptions(), []);

  const [mode, setMode] = useState<"full" | "starter">("full");
  const [targetUserId, setTargetUserId] = useState("");
  const [shopName, setShopName] = useState("");
  const [businessType, setBusinessType] = useState<BusinessTypeOption>("Store or shop");
  const [countryIso, setCountryIso] = useState("PH");
  const [taxStatus, setTaxStatus] = useState<TaxStatus>("vat_registered");
  const [currencyCode, setCurrencyCode] = useState("PHP");
  const [timezone, setTimezone] = useState("Asia/Manila");
  const [city, setCity] = useState("");
  const [multiShop, setMultiShop] = useState(false);
  const [saving, setSaving] = useState(false);
  const [starterResult, setStarterResult] = useState<{
    businessId: string;
    onboardingUrl: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStarterResult(null);
    setCopied(false);

    if (existingBusiness) {
      const countryEntry = getCountryEntry(existingBusiness.country || "PH");
      const packCode = (countryEntry?.packCountryCode ?? "PH") as CountryCode;
      setMode("full");
      setTargetUserId(existingBusiness.owner_user_id || initialTargetUserId || users[0]?.id || "");
      setShopName(existingBusiness.name ?? "");
      setBusinessType(dbTypeToOption(existingBusiness.type));
      setCountryIso(countryEntry?.code ?? "PH");
      setCurrencyCode(existingBusiness.currency || countryEntry?.defaultCurrency || "PHP");
      setTimezone(existingBusiness.timezone || countryEntry?.defaultTimezone || "Asia/Manila");
      setCity(existingBusiness.address ?? "");
      setTaxStatus(defaultTaxStatusForPack(packCode));
      setMultiShop(false);
    } else {
      const defaultCountry = getCountryEntry("PH")!;
      setMode("full");
      setTargetUserId(initialTargetUserId || users[0]?.id || "");
      setShopName("");
      setBusinessType("Store or shop");
      setCountryIso(defaultCountry.code);
      setCurrencyCode(defaultCountry.defaultCurrency);
      setTimezone(defaultCountry.defaultTimezone);
      setTaxStatus(defaultTaxStatusForPack(defaultCountry.packCountryCode));
      setCity("");
      setMultiShop(false);
    }
  }, [open, existingBusiness, initialTargetUserId, users]);

  const selectedCountry = useMemo(
    () => getCountryEntry(countryIso) ?? getCountryEntry("PH")!,
    [countryIso],
  );
  const activePack = useMemo(
    () => getCountryPack(selectedCountry.packCountryCode),
    [selectedCountry],
  );

  function handleCountryChange(nextIso: string) {
    setCountryIso(nextIso);
    const entry = getCountryEntry(nextIso);
    if (!entry) return;
    setCurrencyCode(entry.defaultCurrency);
    setTimezone(entry.defaultTimezone);
    setTaxStatus(defaultTaxStatusForPack(entry.packCountryCode));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!targetUserId) {
      toast.error("Select the owner user account.");
      return;
    }
    if (!shopName.trim()) {
      toast.error("Enter a shop name.");
      return;
    }
    if (mode === "full" && (!taxStatus || !currencyCode || !timezone)) {
      toast.error("Complete the country, tax, currency, and timezone fields.");
      return;
    }

    setSaving(true);
    try {
      const res = await adminSetUpUserBusiness({
        data: {
          mode,
          targetUserId,
          existingBusinessId: existingBusiness?.id ?? null,
          shopName: shopName.trim(),
          dbType: mapLabelToBusinessType(businessType),
          country: selectedCountry.code,
          countryName: selectedCountry.name,
          packCountryCode: selectedCountry.packCountryCode,
          taxStatus,
          currencyCode,
          timezone,
          city: city.trim(),
          multiShop,
        },
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "businesses"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "users"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "overview"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "subscriptions"] }),
      ]);
      onCompleted?.();

      if (res.mode === "starter") {
        setStarterResult({
          businessId: res.businessId,
          onboardingUrl: res.onboardingUrl,
        });
        toast.success(
          existingBusiness
            ? "Starter shell updated. Share the onboarding link with the owner."
            : "Starter shop created. Share the setup link with the owner.",
        );
      } else {
        toast.success(
          existingBusiness
            ? "Business setup completed and saved."
            : "Business fully set up for the selected user.",
        );
        onOpenChange(false);
      }
    } catch (err) {
      toast.error(extractErrorMessage(err, "Could not save business setup."));
    } finally {
      setSaving(false);
    }
  }

  async function copyOnboardingLink() {
    if (!starterResult?.onboardingUrl) return;
    try {
      await navigator.clipboard.writeText(starterResult.onboardingUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy link automatically.");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {existingBusiness ? `Set up ${existingBusiness.name}` : "Set up business for user"}
          </DialogTitle>
          <DialogDescription>
            {starterResult
              ? "The starter business and owner trial are ready. Send this link so the owner finishes onboarding."
              : "Choose Full setup to configure the shop immediately, or Starter shell to let the owner finish onboarding on next login."}
          </DialogDescription>
        </DialogHeader>

        {starterResult ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-muted/40 p-4">
              <div className="text-xs font-medium text-muted-foreground">Owner onboarding link</div>
              <div className="mt-2 flex items-center gap-2">
                <input
                  readOnly
                  value={starterResult.onboardingUrl}
                  aria-label="Owner onboarding link"
                  className="h-10 flex-1 rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                />
                <button
                  type="button"
                  onClick={copyOnboardingLink}
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted/60"
                >
                  {copied ? (
                    <Check className="size-4 text-emerald-600" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                  <span>{copied ? "Copied" : "Copy link"}</span>
                </button>
              </div>
            </div>
            <DialogFooter>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
              >
                Done
              </button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Setup Mode Segmented Control */}
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
              <button
                type="button"
                onClick={() => setMode("full")}
                className={cn(
                  "h-9 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors",
                  mode === "full"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Full setup
              </button>
              <button
                type="button"
                onClick={() => setMode("starter")}
                className={cn(
                  "h-9 cursor-pointer whitespace-nowrap rounded-md px-3 text-xs font-semibold transition-colors",
                  mode === "starter"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Starter shell
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-foreground">Owner account</span>
                <select
                  value={targetUserId}
                  onChange={(e) => setTargetUserId(e.target.value)}
                  disabled={Boolean(initialTargetUserId && !existingBusiness)}
                  className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground disabled:opacity-70"
                >
                  <option value="">Select user account...</option>
                  {users.map((u) => {
                    const label = u.full_name?.trim()
                      ? `${u.full_name} (${u.email ?? u.id})`
                      : u.email || u.id;
                    return (
                      <option key={u.id} value={u.id}>
                        {label}
                      </option>
                    );
                  })}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-foreground">Shop name</span>
                <input
                  type="text"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="e.g. Harbor Brew Coffee"
                  className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-foreground">Business type</span>
                <select
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value as BusinessTypeOption)}
                  className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                >
                  {BUSINESS_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-foreground">Country</span>
                <select
                  value={countryIso}
                  onChange={(e) => handleCountryChange(e.target.value)}
                  className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                >
                  {countryOptions.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-foreground">City / address</span>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Optional city or street"
                  className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                />
              </label>

              {mode === "full" && (
                <>
                  <label className="block space-y-1.5 sm:col-span-2">
                    <span className="text-xs font-medium text-foreground">
                      Tax registration status
                    </span>
                    <select
                      value={taxStatus}
                      onChange={(e) => setTaxStatus(e.target.value as TaxStatus)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                    >
                      {activePack.statuses.map((st) => (
                        <option key={st.value} value={st.value}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-foreground">Currency</span>
                    <select
                      value={currencyCode}
                      onChange={(e) => setCurrencyCode(e.target.value)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                    >
                      {currencyOptions.map((curr) => (
                        <option key={curr.code} value={curr.code}>
                          {curr.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-foreground">Timezone</span>
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground"
                    >
                      {timezoneOptions.map((tz) => (
                        <option key={tz.id} value={tz.id}>
                          {tz.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex cursor-pointer items-center gap-2.5 pt-1 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={multiShop}
                      onChange={(e) => setMultiShop(e.target.checked)}
                      className="size-4 rounded border-border"
                    />
                    <span className="text-xs text-muted-foreground">
                      Enable multi-location inventory tracking from day one
                    </span>
                  </label>
                </>
              )}
            </div>

            <DialogFooter>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                disabled={saving}
                className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted/60"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
              >
                {saving
                  ? "Saving..."
                  : mode === "full"
                    ? existingBusiness
                      ? "Save & complete setup"
                      : "Create & set up shop"
                    : existingBusiness
                      ? "Save starter shell"
                      : "Create starter shell"}
              </button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
