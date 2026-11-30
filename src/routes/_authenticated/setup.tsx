/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Lock,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";

import { callRpc, typedDb, type TypedInsert } from "@/lib/db";
import { useBusiness } from "@/lib/business-context";
import {
  BUSINESS_TYPES,
  COSTING_METHODS,
  COSTING_PLAIN,
  COUNTRIES,
  CURRENCIES,
  FEATURE_GROUPS,
  PRODUCT_CAPABILITIES,
  STARTER_UNITS,
  TRACK_ITEMS,
  WIZARD_LOCATION_TYPES,
  type FeatureKey,
  type ProductCapability,
} from "@/lib/business-config";
import { capabilityLabel, configurationHealth, type CapabilityKey } from "@/lib/capabilities";
import {
  WIZARD_STEPS,
  activeDependentsForDisable,
  computePresetDiff,
  disableFeatureWithDependents,
  emptySetupDraft,
  enableFeatureWithPrerequisites,
  hydrateSetupDraft,
  planUnitMutations,
  planWarehouseMutations,
  validateConversionRules,
  type SetupDraft,
} from "@/lib/setup-wizard";
import { INVENTORY_TIMINGS } from "@/lib/sales";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/setup")({
  head: () => ({
    meta: [
      { title: "Business Setup — Daraven ERP" },
      {
        name: "description",
        content:
          "Set up Daraven ERP around how your business actually tracks stock, compliance, costs and sales.",
      },
      { property: "og:title", content: "Business Setup — Daraven ERP" },
      {
        property: "og:description",
        content:
          "Set up Daraven ERP around how your business actually tracks stock, compliance, costs and sales.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SetupWizard,
});

const BASIC_INVENTORY: FeatureKey[] = [
  "track_quantity",
  "track_cost",
  "enable_low_stock_alerts",
  "enable_stock_counts",
  "enable_purchasing",
  "enable_sales",
];

const ADVANCED_INVENTORY: FeatureKey[] = FEATURE_GROUPS.flatMap((g) =>
  g.items.map((i) => i.key),
).filter((k) => !BASIC_INVENTORY.includes(k));

const FEATURE_META = Object.fromEntries(
  FEATURE_GROUPS.flatMap((g) => g.items).map((i) => [i.key, i]),
) as Record<FeatureKey, { key: FeatureKey; label: string; hint: string }>;

function ToggleCard({
  title,
  hint,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border p-4 text-left transition",
        checked
          ? "border-primary bg-primary/5 ring-1 ring-primary/30"
          : "border-border hover:border-primary/40 hover:bg-muted/40",
        disabled && "cursor-not-allowed opacity-60",
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border",
          checked ? "border-primary bg-primary text-primary-foreground" : "border-border",
        )}
      >
        {checked && <Check className="size-3.5" />}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

function SwitchRow({
  title,
  hint,
  checked,
  onChange,
}: {
  title: string;
  hint: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-3">
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function SetupWizard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    business,
    businessId,
    loading,
    onboarding,
    onboardingLoaded,
    isAdmin,
    refresh,
    refreshSettings,
  } = useBusiness();

  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<SetupDraft>(emptySetupDraft);
  const [hydrated, setHydrated] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [presetDialogOpen, setPresetDialogOpen] = useState(false);
  const [disablePrompt, setDisablePrompt] = useState<{
    key: CapabilityKey;
    dependents: CapabilityKey[];
  } | null>(null);

  const dbStateQuery = useQuery({
    queryKey: ["setup-hydration", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      if (!businessId) return null;
      const [complianceRes, settingsRes, warehousesRes, unitsRes, conversionsRes, costedRes] =
        await Promise.all([
          typedDb
            .from("business_compliance")
            .select("*")
            .eq("business_id", businessId)
            .maybeSingle(),
          typedDb.from("business_settings").select("*").eq("business_id", businessId).maybeSingle(),
          typedDb
            .from("warehouses")
            .select("id,name,type,location,is_default")
            .eq("business_id", businessId)
            .order("created_at"),
          typedDb.from("units_of_measure").select("code").eq("business_id", businessId),
          typedDb
            .from("unit_conversions")
            .select("from_unit,to_unit,factor")
            .eq("business_id", businessId)
            .is("product_id", null),
          callRpc("business_has_costed_stock", { _business_id: businessId }),
        ]);

      return {
        compliance: complianceRes.data as Record<string, unknown> | null,
        settings: settingsRes.data as Record<string, unknown> | null,
        warehouses: warehousesRes.data ?? [],
        units: unitsRes.data ?? [],
        conversions: conversionsRes.data ?? [],
        costingLocked: Boolean(costedRes.data),
      };
    },
  });

  useEffect(() => {
    if (hydrated || !business || !onboardingLoaded || dbStateQuery.isLoading) return;
    const loaded = hydrateSetupDraft({
      business: business as Record<string, unknown>,
      compliance: dbStateQuery.data?.compliance,
      settings: dbStateQuery.data?.settings,
      warehouses: dbStateQuery.data?.warehouses,
      units: dbStateQuery.data?.units,
      conversions: dbStateQuery.data?.conversions,
      onboarding: onboarding as { completed?: boolean | null; draft?: unknown } | null,
    });
    setDraft(loaded);
    if (onboarding && !onboarding.completed && onboarding.current_step) {
      setStep(Math.min(Math.max(Number(onboarding.current_step) || 1, 1), WIZARD_STEPS.length));
    }
    setHydrated(true);
  }, [business, onboarding, onboardingLoaded, dbStateQuery.isLoading, dbStateQuery.data, hydrated]);

  const costingLocked = !!dbStateQuery.data?.costingLocked;
  const set = (patch: Partial<SetupDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const setLegal = (patch: Partial<SetupDraft["legal"]>) =>
    setDraft((d) => ({ ...d, legal: { ...d.legal, ...patch } }));
  const setSales = (patch: Partial<SetupDraft["salesAndPurchasing"]>) =>
    setDraft((d) => ({ ...d, salesAndPurchasing: { ...d.salesAndPurchasing, ...patch } }));

  const on = (key: FeatureKey) => !!draft.features[key];
  const health = configurationHealth(draft.features);
  const presetPreview = useMemo(
    () => computePresetDiff(draft.features, draft.costing, draft.type, costingLocked),
    [draft.features, draft.costing, draft.type, costingLocked],
  );
  const conversionErrors = useMemo(
    () => validateConversionRules(draft.conversions),
    [draft.conversions],
  );

  function handleFeatureToggle(key: CapabilityKey, value: boolean) {
    if (value) {
      set({
        features: enableFeatureWithPrerequisites(draft.features, key),
      });
      return;
    }
    const deps = activeDependentsForDisable(draft.features, key);
    if (deps.length > 0) {
      setDisablePrompt({ key, dependents: deps });
      return;
    }
    set({
      features: disableFeatureWithDependents(draft.features, key),
    });
  }

  function confirmDisableWithDependents() {
    if (!disablePrompt) return;
    set({
      features: disableFeatureWithDependents(draft.features, disablePrompt.key),
    });
    setDisablePrompt(null);
  }

  function applyRecommendedPreset() {
    const nextFeatures = { ...presetPreview.recommended } as Partial<Record<FeatureKey, boolean>>;
    set({
      features: nextFeatures,
      costing: presetPreview.costingChange ? presetPreview.costingChange.to : draft.costing,
    });
    setPresetDialogOpen(false);
    toast.success("Recommended preset applied — review anything else you'd like to adjust.");
  }

  function toggleTrack(key: string) {
    const item = TRACK_ITEMS.find((t) => t.key === key);
    if (!item) return;
    const selected = draft.tracks.includes(key);
    const tracks = selected ? draft.tracks.filter((t) => t !== key) : [...draft.tracks, key];
    let features = { ...draft.features };
    if (!selected) {
      for (const f of item.features) {
        features = enableFeatureWithPrerequisites(features, f);
      }
    }
    set({ tracks, features });
  }

  async function saveDraft(nextStep = step, silent = false) {
    if (!businessId) return;
    const { error } = await typedDb.from("business_onboarding").upsert(
      {
        business_id: businessId,
        draft: draft as any,
        current_step: nextStep,
      },
      { onConflict: "business_id" },
    );
    if (error && !silent) toast.error(error.message);
    else if (!silent) toast.success("Progress saved — you can finish this later.");
  }

  function next() {
    if (step === 1 && !draft.name.trim()) return toast.error("Business name is required");
    if (step === 7 && conversionErrors.length > 0) {
      return toast.error(conversionErrors[0]);
    }
    const n = Math.min(step + 1, WIZARD_STEPS.length);
    setStep(n);
    void saveDraft(n, true);
  }

  function back() {
    setStep((s) => Math.max(1, s - 1));
  }

  async function complete() {
    if (!businessId) return;
    if (!draft.name.trim()) return toast.error("Business name is required");
    if (conversionErrors.length > 0) {
      setStep(7);
      return toast.error(conversionErrors[0]);
    }
    setSaving(true);
    try {
      const multi = draft.locationMode === "many";
      let features = { ...draft.features };
      if (multi) {
        features = enableFeatureWithPrerequisites(features, "track_locations");
        features = enableFeatureWithPrerequisites(features, "enable_stock_transfers");
      }

      const { error: bizError } = await typedDb
        .from("businesses")
        .update({
          name: draft.name.trim(),
          type: draft.type,
          industry: draft.industry.trim() || null,
          country: draft.country,
          currency: draft.currency,
          timezone: draft.timezone,
        })
        .eq("id", businessId);
      if (bizError) throw bizError;

      const isVat = draft.legal.vat_registration_type === "vat";
      const { error: complianceError } = await typedDb.from("business_compliance").upsert(
        {
          business_id: businessId,
          jurisdiction: draft.legal.jurisdiction,
          vat_registration_type: draft.legal.vat_registration_type,
          is_vat_registered: isVat,
          legal_name: draft.legal.legal_name.trim() || null,
          trade_name: draft.legal.trade_name.trim() || null,
          tin: draft.legal.tin.trim() || null,
          tin_branch_code:
            draft.legal.jurisdiction === "PH" ? draft.legal.tin_branch_code.trim() || null : null,
          rdo_code: draft.legal.jurisdiction === "PH" ? draft.legal.rdo_code.trim() || null : null,
          business_address: draft.legal.business_address.trim() || null,
          invoice_title: draft.legal.invoice_title || "SALES INVOICE",
          base_currency: draft.currency,
          timezone: draft.timezone,
        },
        { onConflict: "business_id" },
      );
      if (complianceError) throw complianceError;

      const settingsPayload: Record<string, any> = {
        business_id: businessId,
        costing_method: costingLocked
          ? (dbStateQuery.data?.settings?.costing_method ?? draft.costing)
          : draft.costing,
        tax_name: draft.salesAndPurchasing.tax_name.trim() || "Tax",
        tax_rate: Math.max(0, Number(draft.salesAndPurchasing.tax_rate) || 0),
        tax_inclusive: !!draft.salesAndPurchasing.tax_inclusive,
        sales_inventory_timing: draft.salesAndPurchasing.sales_inventory_timing,
        sales_bom_mode: draft.salesAndPurchasing.sales_bom_mode,
        discount_limit_percent: Math.max(
          0,
          Number(draft.salesAndPurchasing.discount_limit_percent) || 0,
        ),
        po_approval_threshold: Math.max(
          0,
          Number(draft.salesAndPurchasing.po_approval_threshold) || 0,
        ),
        allow_negative_stock: !!draft.salesAndPurchasing.allow_negative_stock,
        negative_stock_requires_approval:
          !!draft.salesAndPurchasing.negative_stock_requires_approval,
        extra: {
          ...(dbStateQuery.data?.settings?.extra &&
          typeof dbStateQuery.data.settings.extra === "object"
            ? (dbStateQuery.data.settings.extra as Record<string, unknown>)
            : {}),
          product_capabilities: draft.capabilities,
          tracks: draft.tracks,
        },
      };
      FEATURE_GROUPS.flatMap((g) => g.items).forEach(
        (i) => (settingsPayload[i.key] = !!features[i.key]),
      );

      const { error: settingsError } = await typedDb
        .from("business_settings")
        .upsert(settingsPayload as TypedInsert<"business_settings">, { onConflict: "business_id" });
      if (settingsError) throw settingsError;

      // Deduplicated warehouses sync
      const { data: existingWh } = await typedDb
        .from("warehouses")
        .select("id,name,is_default")
        .eq("business_id", businessId);
      const whPlan = planWarehouseMutations(existingWh ?? [], draft.locations, multi);
      for (const upd of whPlan.updates) {
        const { error } = await typedDb
          .from("warehouses")
          .update({ name: upd.name, type: upd.type, location: upd.location })
          .eq("id", upd.id);
        if (error) throw error;
      }
      if (whPlan.inserts.length > 0) {
        const { error } = await typedDb.from("warehouses").insert(
          whPlan.inserts.map((ins) => ({
            ...ins,
            business_id: businessId,
          })),
        );
        if (error) throw error;
      }

      // Deduplicated units & same-family validated global conversions
      const [{ data: existingUnits }, { data: existingConv }] = await Promise.all([
        typedDb.from("units_of_measure").select("code").eq("business_id", businessId),
        typedDb
          .from("unit_conversions")
          .select("from_unit,to_unit")
          .eq("business_id", businessId)
          .is("product_id", null),
      ]);
      const unitPlan = planUnitMutations(
        (existingUnits ?? []).map((u) => String(u.code ?? "")),
        (existingConv ?? []).map((c) => ({
          from_unit: String(c.from_unit),
          to_unit: String(c.to_unit),
        })),
        draft.units,
        draft.conversions,
      );
      if (unitPlan.unitsToInsert.length > 0) {
        const { error } = await typedDb
          .from("units_of_measure")
          .insert(unitPlan.unitsToInsert.map((u) => ({ ...u, business_id: businessId })));
        if (error) throw error;
      }
      if (unitPlan.conversionsToInsert.length > 0) {
        const { error } = await typedDb.from("unit_conversions").insert(
          unitPlan.conversionsToInsert.map((c) => ({
            business_id: businessId,
            from_unit: c.from_unit.trim(),
            to_unit: c.to_unit.trim(),
            factor: Number(c.factor),
          })),
        );
        if (error) throw error;
      }

      const { error: onbError } = await typedDb.from("business_onboarding").upsert(
        {
          business_id: businessId,
          draft: draft as any,
          current_step: WIZARD_STEPS.length,
          completed: true,
          completed_at: new Date().toISOString(),
        },
        { onConflict: "business_id" },
      );
      if (onbError) throw onbError;

      refresh();
      refreshSettings();
      queryClient.invalidateQueries();
      setDone(true);
    } catch (e: any) {
      toast.error(e?.message ?? "Setup could not be saved");
    } finally {
      setSaving(false);
    }
  }

  const countryOptions = useMemo(() => COUNTRIES, []);

  if (loading || !business || !hydrated) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md space-y-3 py-24 text-center">
        <h1 className="font-display text-xl font-semibold">Setup is owner-only</h1>
        <p className="text-sm text-muted-foreground">
          Ask a business owner or admin to finish the workspace setup.
        </p>
        <Button onClick={() => navigate({ to: "/dashboard" })}>Go to dashboard</Button>
      </div>
    );
  }

  if (done) {
    return (
      <div className="mx-auto flex min-h-screen max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
        <CheckCircle2 className="size-14 text-success" />
        <h1 className="font-display text-2xl font-semibold">
          Your Daraven ERP workspace is ready.
        </h1>
        <p className="text-sm text-muted-foreground">
          Your profile, compliance, inventory rules, locations and units are saved.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button onClick={() => navigate({ to: "/products" })}>Add First Product</Button>
          <Button variant="outline" onClick={() => navigate({ to: "/dashboard" })}>
            Go to dashboard
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold">Business setup</h1>
            <p className="text-sm text-muted-foreground tabular-nums">
              Step {step} of {WIZARD_STEPS.length} — {WIZARD_STEPS[step - 1]}
            </p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate({ to: "/dashboard" })}>
            Skip for now
          </Button>
        </div>
        <div className="flex gap-1.5">
          {WIZARD_STEPS.map((s, i) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                if (i + 1 <= step || (step === 1 && draft.name.trim())) setStep(i + 1);
              }}
              aria-label={`Step ${i + 1}: ${s}`}
              className={cn(
                "h-1.5 flex-1 rounded-full transition",
                i < step ? "bg-primary" : "bg-muted",
              )}
              title={s}
            />
          ))}
        </div>
      </div>

      {/* Step 1: Business profile */}
      {step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Business profile</CardTitle>
            <CardDescription>
              Selecting a business type updates your profile label without overwriting custom
              toggles. Use the preset button whenever you want to preview recommended switches.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="text-xs">Business name</Label>
              <Input
                className="mt-1.5"
                value={draft.name}
                onChange={(e) => set({ name: e.target.value })}
                placeholder="Beef N Buns"
              />
            </div>
            <div className="min-w-0">
              <Label className="text-xs">Business type</Label>
              <Select value={draft.type} onValueChange={(type) => set({ type })}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BUSINESS_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {BUSINESS_TYPES.find((t) => t.value === draft.type)?.summary}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2 gap-2"
                onClick={() => setPresetDialogOpen(true)}
              >
                <Sparkles className="size-3.5" /> Preview &amp; apply recommended preset
              </Button>
            </div>
            <div className="min-w-0">
              <Label className="text-xs">Industry (optional)</Label>
              <Input
                className="mt-1.5"
                value={draft.industry}
                onChange={(e) => set({ industry: e.target.value })}
                placeholder="Fast food"
              />
            </div>
            <div className="min-w-0">
              <Label className="text-xs">Country</Label>
              <Select
                value={draft.country}
                onValueChange={(v) => {
                  const c = countryOptions.find((x) => x.code === v)!;
                  set({
                    country: v,
                    currency: c.currency,
                    timezone: c.timezone,
                  });
                  setLegal({ jurisdiction: v === "PH" ? "PH" : "OTHER" });
                }}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {countryOptions.map((c) => (
                    <SelectItem key={c.code} value={c.code}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0">
              <Label className="text-xs">Currency</Label>
              <Select value={draft.currency} onValueChange={(v) => set({ currency: v })}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 sm:col-span-2">
              <Label className="text-xs">Timezone</Label>
              <Input
                className="mt-1.5"
                value={draft.timezone}
                onChange={(e) => set({ timezone: e.target.value })}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Legal & tax */}
      {step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Legal &amp; tax registration</CardTitle>
            <CardDescription>
              Used on receipts, invoices, tax journals and BIR exports. Businesses default to
              non-VAT until registered here.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label className="text-xs">Tax rules / jurisdiction</Label>
              <Select
                value={draft.legal.jurisdiction}
                onValueChange={(v) => setLegal({ jurisdiction: v as "PH" | "OTHER" })}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="PH">Philippines (BIR / VAT)</SelectItem>
                  <SelectItem value="OTHER">Other (generic VAT / sales tax)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">VAT status</Label>
              <Select
                value={draft.legal.vat_registration_type}
                onValueChange={(v) => {
                  const vatType = v as SetupDraft["legal"]["vat_registration_type"];
                  setLegal({ vat_registration_type: vatType });
                  if (
                    vatType === "vat" &&
                    draft.legal.jurisdiction === "PH" &&
                    draft.salesAndPurchasing.tax_rate === 0
                  ) {
                    setSales({ tax_name: "VAT", tax_rate: 12, tax_inclusive: true });
                  }
                }}
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="non_vat">Not VAT-registered</SelectItem>
                  <SelectItem value="vat">VAT-registered</SelectItem>
                  <SelectItem value="vat_exempt">VAT-exempt business</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Registered legal name</Label>
              <Input
                className="mt-1.5"
                value={draft.legal.legal_name}
                onChange={(e) => setLegal({ legal_name: e.target.value })}
                placeholder={draft.name || "Registered legal entity"}
              />
            </div>
            <div>
              <Label className="text-xs">Trade name</Label>
              <Input
                className="mt-1.5"
                value={draft.legal.trade_name}
                onChange={(e) => setLegal({ trade_name: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-xs">TIN</Label>
              <Input
                className="mt-1.5"
                value={draft.legal.tin}
                onChange={(e) => setLegal({ tin: e.target.value })}
                placeholder="123-456-789-000"
              />
            </div>
            {draft.legal.jurisdiction === "PH" && (
              <>
                <div>
                  <Label className="text-xs">TIN branch code</Label>
                  <Input
                    className="mt-1.5"
                    value={draft.legal.tin_branch_code}
                    onChange={(e) => setLegal({ tin_branch_code: e.target.value })}
                    placeholder="000"
                  />
                </div>
                <div>
                  <Label className="text-xs">RDO code</Label>
                  <Input
                    className="mt-1.5"
                    value={draft.legal.rdo_code}
                    onChange={(e) => setLegal({ rdo_code: e.target.value })}
                    placeholder="050"
                  />
                </div>
                <div>
                  <Label className="text-xs">Printed document title</Label>
                  <Select
                    value={draft.legal.invoice_title}
                    onValueChange={(invoice_title) => setLegal({ invoice_title })}
                  >
                    <SelectTrigger className="mt-1.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="SALES INVOICE">SALES INVOICE</SelectItem>
                      <SelectItem value="OFFICIAL RECEIPT">OFFICIAL RECEIPT</SelectItem>
                      <SelectItem value="THIS SERVES AS YOUR SALES INVOICE">
                        THIS SERVES AS YOUR SALES INVOICE
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}
            <div className="sm:col-span-2">
              <Label className="text-xs">Registered business address</Label>
              <Input
                className="mt-1.5"
                value={draft.legal.business_address}
                onChange={(e) => setLegal({ business_address: e.target.value })}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 3: What you sell */}
      {step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What you sell &amp; track</CardTitle>
            <CardDescription>
              Selecting items turns on matching capabilities and their required prerequisites.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {TRACK_ITEMS.map((t) => (
              <ToggleCard
                key={t.key}
                title={t.label}
                hint={t.hint}
                checked={draft.tracks.includes(t.key)}
                onChange={() => toggleTrack(t.key)}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {/* Step 4: Inventory & tracking */}
      {step === 4 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Inventory &amp; tracking capabilities</CardTitle>
            <CardDescription>
              Turning a capability on enables its prerequisites automatically. Turning one off warns
              you if any active features depend on it.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {BASIC_INVENTORY.map((k) => (
                <SwitchRow
                  key={k}
                  title={FEATURE_META[k].label}
                  hint={FEATURE_META[k].hint}
                  checked={on(k)}
                  onChange={(v) => handleFeatureToggle(k, v)}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={() => setAdvanced((a) => !a)}
              >
                <ChevronDown className={cn("size-4 transition", advanced && "rotate-180")} />
                Advanced inventory capabilities
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="gap-2"
                onClick={() => setPresetDialogOpen(true)}
              >
                <Sparkles className="size-4" /> Preview type preset
              </Button>
            </div>
            {advanced && (
              <div className="grid gap-3 sm:grid-cols-2">
                {ADVANCED_INVENTORY.map((k) => (
                  <SwitchRow
                    key={k}
                    title={FEATURE_META[k].label}
                    hint={FEATURE_META[k].hint}
                    checked={on(k)}
                    onChange={(v) => handleFeatureToggle(k, v)}
                  />
                ))}
              </div>
            )}
            {health.length > 0 && (
              <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                <p className="text-xs font-medium text-destructive">
                  Missing capability prerequisites
                </p>
                {health.map((item) => (
                  <div
                    key={item.key}
                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <span>
                      <span className="font-medium">{item.label}</span> needs{" "}
                      {item.missing.map(capabilityLabel).join(" and ")}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleFeatureToggle(item.key, true)}
                    >
                      Enable prerequisites
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Step 5: Sales & purchasing */}
      {step === 5 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sales &amp; purchasing rules</CardTitle>
            <CardDescription>
              Configure default tax computation, stock deduction timing, approvals and negative
              stock controls.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label className="text-xs">Default tax label</Label>
              <Input
                className="mt-1.5"
                value={draft.salesAndPurchasing.tax_name}
                onChange={(e) => setSales({ tax_name: e.target.value })}
                placeholder="VAT"
              />
            </div>
            <div>
              <Label className="text-xs">Default tax rate (%)</Label>
              <Input
                className="mt-1.5"
                type="number"
                min={0}
                step="any"
                value={draft.salesAndPurchasing.tax_rate}
                onChange={(e) => setSales({ tax_rate: Number(e.target.value) })}
              />
            </div>
            <div className="sm:col-span-2">
              <SwitchRow
                title="Prices include tax (tax-inclusive)"
                hint="When enabled, catalog and POS selling prices already include tax."
                checked={draft.salesAndPurchasing.tax_inclusive}
                onChange={(v) => setSales({ tax_inclusive: v })}
              />
            </div>
            <div>
              <Label className="text-xs">Deduct inventory on sales</Label>
              <Select
                value={draft.salesAndPurchasing.sales_inventory_timing}
                onValueChange={(v) =>
                  setSales({
                    sales_inventory_timing:
                      v as SetupDraft["salesAndPurchasing"]["sales_inventory_timing"],
                  })
                }
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVENTORY_TIMINGS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Recipe / BOM consumption on sale</Label>
              <Select
                value={draft.salesAndPurchasing.sales_bom_mode}
                onValueChange={(v) =>
                  setSales({
                    sales_bom_mode: v as SetupDraft["salesAndPurchasing"]["sales_bom_mode"],
                  })
                }
              >
                <SelectTrigger className="mt-1.5">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="finished_good">Sell pre-produced finished stock</SelectItem>
                  <SelectItem value="consume_components">Deduct components when sold</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs">Discount limit without manager (%)</Label>
              <Input
                className="mt-1.5"
                type="number"
                min={0}
                max={100}
                step="any"
                value={draft.salesAndPurchasing.discount_limit_percent}
                onChange={(e) => setSales({ discount_limit_percent: Number(e.target.value) })}
              />
            </div>
            <div>
              <Label className="text-xs">PO approval threshold</Label>
              <Input
                className="mt-1.5"
                type="number"
                min={0}
                step="any"
                value={draft.salesAndPurchasing.po_approval_threshold}
                onChange={(e) => setSales({ po_approval_threshold: Number(e.target.value) })}
              />
            </div>
            <div className="sm:col-span-2 space-y-3">
              <SwitchRow
                title="Allow negative stock"
                hint="Allow eligible roles to complete sales when on-hand quantity is zero."
                checked={draft.salesAndPurchasing.allow_negative_stock}
                onChange={(v) => setSales({ allow_negative_stock: v })}
              />
              <SwitchRow
                title="Require manager PIN for negative stock"
                hint="Prompt for an enrolled manager PIN before posting a sale into negative stock."
                checked={draft.salesAndPurchasing.negative_stock_requires_approval}
                onChange={(v) => setSales({ negative_stock_requires_approval: v })}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 6: Locations */}
      {step === 6 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Locations</CardTitle>
            <CardDescription>
              Existing locations stay matched by name so re-running setup never creates duplicates.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <ToggleCard
                title="One location"
                hint="Everything is stocked in a single place."
                checked={draft.locationMode === "one"}
                onChange={() => set({ locationMode: "one" })}
              />
              <ToggleCard
                title="Multiple locations"
                hint="Stores, warehouses, kitchens or sites, with transfers between them."
                checked={draft.locationMode === "many"}
                onChange={() => set({ locationMode: "many" })}
              />
            </div>

            {(draft.locationMode === "many" ? draft.locations : draft.locations.slice(0, 1)).map(
              (loc, i) => (
                <div
                  key={loc.id ?? `loc-${i}`}
                  className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-3"
                >
                  <div className="min-w-0">
                    <Label className="text-xs">Location name</Label>
                    <Input
                      className="mt-1.5"
                      value={loc.name}
                      placeholder="Main Store"
                      onChange={(e) => {
                        const locations = [...draft.locations];
                        locations[i] = { ...loc, name: e.target.value };
                        set({ locations });
                      }}
                    />
                  </div>
                  {draft.locationMode === "many" && (
                    <>
                      <div className="min-w-0">
                        <Label className="text-xs">Type</Label>
                        <Select
                          value={loc.type}
                          onValueChange={(v) => {
                            const locations = [...draft.locations];
                            locations[i] = { ...loc, type: v };
                            set({ locations });
                          }}
                        >
                          <SelectTrigger className="mt-1.5">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {WIZARD_LOCATION_TYPES.map((t) => (
                              <SelectItem key={t.value} value={t.value}>
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="flex items-end gap-2">
                        <div className="min-w-0 flex-1">
                          <Label className="text-xs">Address</Label>
                          <Input
                            className="mt-1.5"
                            value={loc.address}
                            onChange={(e) => {
                              const locations = [...draft.locations];
                              locations[i] = { ...loc, address: e.target.value };
                              set({ locations });
                            }}
                          />
                        </div>
                        {draft.locations.length > 1 && !loc.id && (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Remove location"
                            onClick={() =>
                              set({ locations: draft.locations.filter((_, x) => x !== i) })
                            }
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ),
            )}

            {draft.locationMode === "many" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={() =>
                  set({
                    locations: [...draft.locations, { name: "", type: "warehouse", address: "" }],
                  })
                }
              >
                <Plus className="size-4" /> Add location
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* Step 7: Units */}
      {step === 7 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Units &amp; conversions</CardTitle>
            <CardDescription>
              Measurement units must stay within their measurement family (weight to weight, volume
              to volume) or map packaging containers to stock units.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              {STARTER_UNITS.map((u) => (
                <ToggleCard
                  key={u.code}
                  title={u.name}
                  hint={`${u.code} · ${u.category}`}
                  checked={draft.units.some((x) => x.toLowerCase() === u.code.toLowerCase())}
                  onChange={(v) =>
                    set({
                      units: v
                        ? Array.from(new Set([...draft.units, u.code]))
                        : draft.units.filter((c) => c.toLowerCase() !== u.code.toLowerCase()),
                    })
                  }
                />
              ))}
            </div>

            <div className="space-y-3">
              <p className="text-sm font-medium">Global conversion rules</p>
              {draft.conversions.map((c, i) => (
                <div key={i} className="flex flex-wrap items-end gap-2">
                  <div className="w-24">
                    <Label className="text-xs">1 of</Label>
                    <Input
                      className="mt-1.5"
                      value={c.from_unit}
                      onChange={(e) => {
                        const conversions = [...draft.conversions];
                        conversions[i] = { ...c, from_unit: e.target.value };
                        set({ conversions });
                      }}
                    />
                  </div>
                  <span className="pb-2 text-sm text-muted-foreground">=</span>
                  <div className="w-28">
                    <Label className="text-xs">Quantity</Label>
                    <Input
                      className="mt-1.5"
                      type="number"
                      step="any"
                      value={c.factor}
                      onChange={(e) => {
                        const conversions = [...draft.conversions];
                        conversions[i] = { ...c, factor: Number(e.target.value) };
                        set({ conversions });
                      }}
                    />
                  </div>
                  <div className="w-24">
                    <Label className="text-xs">of</Label>
                    <Input
                      className="mt-1.5"
                      value={c.to_unit}
                      onChange={(e) => {
                        const conversions = [...draft.conversions];
                        conversions[i] = { ...c, to_unit: e.target.value };
                        set({ conversions });
                      }}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove conversion"
                    onClick={() =>
                      set({ conversions: draft.conversions.filter((_, x) => x !== i) })
                    }
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              ))}
              {conversionErrors.length > 0 && (
                <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
                  {conversionErrors.map((err) => (
                    <p key={err}>{err}</p>
                  ))}
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={() =>
                  set({
                    conversions: [
                      ...draft.conversions,
                      { from_unit: "", to_unit: "pcs", factor: 1 },
                    ],
                  })
                }
              >
                <Plus className="size-4" /> Add conversion
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 8: Costing */}
      {step === 8 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Inventory costing</CardTitle>
            <CardDescription>
              Choose how Daraven ERP values inventory on hand and cost of goods sold.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {costingLocked && (
              <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning">
                <Lock className="mt-0.5 size-4 shrink-0" />
                <span>
                  Costing method is locked because this business holds stock or open FIFO cost
                  layers. Bring stocked balances to zero before changing costing method.
                </span>
              </div>
            )}
            {COSTING_METHODS.map((m) => (
              <ToggleCard
                key={m.value}
                title={COSTING_PLAIN[m.value].label}
                hint={COSTING_PLAIN[m.value].hint}
                checked={draft.costing === m.value}
                disabled={costingLocked}
                onChange={() => set({ costing: m.value })}
              />
            ))}
          </CardContent>
        </Card>
      )}

      {/* Step 9: Product defaults */}
      {step === 9 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Product defaults</CardTitle>
            <CardDescription>
              Configure which product fields appear by default in your catalog forms.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {PRODUCT_CAPABILITIES.map((c) => (
                <SwitchRow
                  key={c.key}
                  title={c.label}
                  hint={c.hint}
                  checked={!!draft.capabilities[c.key]}
                  onChange={(v) => set({ capabilities: { ...draft.capabilities, [c.key]: v } })}
                />
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Variants, batches, expiry, serial numbers and recipes follow the tracking choices you
              made in steps 3 and 4.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Step 10: Review */}
      {step === 10 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Review your setup</CardTitle>
            <CardDescription>Use Edit on any section to adjust before saving.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 text-sm">
            <ReviewSection title="Business profile" onEdit={() => setStep(1)}>
              <p className="font-medium">{draft.name || "—"}</p>
              <p className="text-muted-foreground">
                {BUSINESS_TYPES.find((t) => t.value === draft.type)?.label}
                {draft.industry ? ` · ${draft.industry}` : ""}
              </p>
              <p className="text-muted-foreground">
                {COUNTRIES.find((c) => c.code === draft.country)?.name} · {draft.currency} ·{" "}
                {draft.timezone}
              </p>
            </ReviewSection>

            <ReviewSection title="Legal & tax" onEdit={() => setStep(2)}>
              <p className="text-muted-foreground">
                {draft.legal.jurisdiction === "PH" ? "Philippines" : "Other"} ·{" "}
                {draft.legal.vat_registration_type.replace(/_/g, " ").toUpperCase()}
                {draft.legal.tin ? ` · TIN ${draft.legal.tin}` : ""}
              </p>
              {draft.legal.legal_name && (
                <p className="text-muted-foreground">{draft.legal.legal_name}</p>
              )}
            </ReviewSection>

            <ReviewSection title="Inventory & tracking" onEdit={() => setStep(4)}>
              <div className="flex flex-wrap gap-1.5">
                {FEATURE_GROUPS.flatMap((g) => g.items)
                  .filter((i) => on(i.key))
                  .map((i) => (
                    <Badge key={i.key} variant="secondary">
                      {i.label}
                    </Badge>
                  ))}
              </div>
            </ReviewSection>

            <ReviewSection title="Sales & purchasing" onEdit={() => setStep(5)}>
              <p className="text-muted-foreground tabular-nums">
                {draft.salesAndPurchasing.tax_name} {draft.salesAndPurchasing.tax_rate}% (
                {draft.salesAndPurchasing.tax_inclusive ? "inclusive" : "exclusive"}) · Negative
                stock {draft.salesAndPurchasing.allow_negative_stock ? "allowed" : "blocked"}
              </p>
            </ReviewSection>

            <ReviewSection title="Locations" onEdit={() => setStep(6)}>
              {(draft.locationMode === "many" ? draft.locations : draft.locations.slice(0, 1))
                .filter((l) => l.name.trim())
                .map((l, idx) => (
                  <p key={l.id ?? `${l.name}-${idx}`} className="text-muted-foreground">
                    {l.name} ({l.type})
                  </p>
                ))}
            </ReviewSection>

            <ReviewSection title="Units & conversions" onEdit={() => setStep(7)}>
              <p className="text-muted-foreground">
                {draft.units.join(", ")} · {draft.conversions.length} conversion rule(s)
              </p>
            </ReviewSection>

            <ReviewSection title="Costing" onEdit={() => setStep(8)}>
              <p className="text-muted-foreground">
                {COSTING_PLAIN[draft.costing].label}
                {costingLocked ? " (locked while stock on hand)" : ""}
              </p>
            </ReviewSection>

            <ReviewSection title="Product defaults" onEdit={() => setStep(9)}>
              <div className="flex flex-wrap gap-1.5">
                {PRODUCT_CAPABILITIES.filter((c) => draft.capabilities[c.key]).map((c) => (
                  <Badge key={c.key} variant="secondary">
                    {c.label}
                  </Badge>
                ))}
              </div>
            </ReviewSection>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" className="gap-2" onClick={back} disabled={step === 1}>
          <ArrowLeft className="size-4" /> Back
        </Button>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" onClick={() => void saveDraft()}>
            Save and continue later
          </Button>
          {step < WIZARD_STEPS.length ? (
            <Button className="gap-2" onClick={next}>
              Continue <ArrowRight className="size-4" />
            </Button>
          ) : (
            <Button className="gap-2" onClick={complete} disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Complete setup
            </Button>
          )}
        </div>
      </div>

      {/* Explicit business-type preset diff preview dialog */}
      <Dialog open={presetDialogOpen} onOpenChange={setPresetDialogOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Apply recommended preset for{" "}
              {BUSINESS_TYPES.find((t) => t.value === draft.type)?.label}?
            </DialogTitle>
            <DialogDescription>
              Review the exact capability changes before applying this business-type preset.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            {presetPreview.featureChanges.length === 0 && !presetPreview.costingChange ? (
              <p className="text-muted-foreground">
                Your current capabilities already match the recommended preset.
              </p>
            ) : (
              <>
                {presetPreview.featureChanges.map((change) => (
                  <div
                    key={change.key}
                    className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs"
                  >
                    <span className="font-medium">{change.label}</span>
                    <span className="text-muted-foreground">
                      {change.from ? "On" : "Off"} →{" "}
                      <strong className={change.to ? "text-success" : "text-destructive"}>
                        {change.to ? "On" : "Off"}
                      </strong>
                    </span>
                  </div>
                ))}
                {presetPreview.costingChange && (
                  <div className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs">
                    <span className="font-medium">Costing method</span>
                    <span className="text-muted-foreground">
                      {COSTING_PLAIN[presetPreview.costingChange.from].label} →{" "}
                      <strong>{COSTING_PLAIN[presetPreview.costingChange.to].label}</strong>
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPresetDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={applyRecommendedPreset}>Apply preset</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Active dependent confirmation dialog */}
      <Dialog open={!!disablePrompt} onOpenChange={(o) => !o && setDisablePrompt(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-warning" />
              Disable {disablePrompt ? capabilityLabel(disablePrompt.key) : ""}?
            </DialogTitle>
            <DialogDescription>
              Disabling this capability will also turn off the following active dependent
              capabilities:
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-1.5">
            {disablePrompt?.dependents.map((dep) => (
              <Badge key={dep} variant="secondary">
                {capabilityLabel(dep)}
              </Badge>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDisablePrompt(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={confirmDisableWithDependents}>
              Turn off all
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ReviewSection({
  title,
  onEdit,
  children,
}: {
  title: string;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </p>
        <Button variant="ghost" size="sm" onClick={onEdit}>
          Edit
        </Button>
      </div>
      {children}
    </div>
  );
}

export type { ProductCapability };
