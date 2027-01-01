import { useState } from "react";
import { ChevronDown, ChevronUp, Info, Plus, Trash2 } from "lucide-react";
import {
  buildUsTaxSettingsFromPreset,
  computeCombinedRate,
  formatUsRatePercent,
  resolveRecommendedUsPresetForState,
  US_COMPLIANCE_DISCLAIMER,
  US_COMPONENT_TYPE_LABELS,
  US_STATES,
  US_TAX_PRESETS,
  type UsComponentType,
  type UsSourcingRule,
  type UsTaxComponent,
  type UsTenantTaxSettings,
} from "@/lib/tax/us-sales-tax";
import { cn } from "@/lib/utils";

const COMPONENT_TYPES: UsComponentType[] = ["STATE", "COUNTY", "CITY", "SPECIAL_DISTRICT"];

const FRIENDLY_PRESET_LABELS: Record<string, { title: string; subtitle: string }> = {
  tx_major_metro: {
    title: "Texas Metro (8.25%)",
    subtitle: "Sample rate · Editable",
  },
  ca_base_district: {
    title: "California (8.25%)",
    subtitle: "Sample rate · Editable",
  },
  ny_nyc_combined: {
    title: "New York City (8.875%)",
    subtitle: "Sample rate · Editable",
  },
  no_sales_tax: {
    title: "No sales tax (0.00%)",
    subtitle: "OR, DE, MT, NH, AK",
  },
  custom_us: {
    title: "Custom rate",
    subtitle: "Enter your own numbers",
  },
};

export function UsSalesTaxSetupPanel({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: UsTenantTaxSettings;
  onChange: (next: UsTenantTaxSettings) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const components = value.activeGroup?.components ?? [];
  const combinedRate = computeCombinedRate(components);
  const activeSummaryParts = components
    .filter((c) => c.isActive !== false && Number(c.ratePercent) > 0)
    .map(
      (c) => `${formatUsRatePercent(c.ratePercent)} ${US_COMPONENT_TYPE_LABELS[c.componentType]}`,
    );
  const sourcingSummary =
    value.sourcingRule === "DESTINATION"
      ? "Based on customer shipping address"
      : "Based on your store location";

  function handleStateChange(nextState: string) {
    const code = nextState.toUpperCase();
    const recommendedPreset = resolveRecommendedUsPresetForState(code);
    const built = buildUsTaxSettingsFromPreset(recommendedPreset, {
      stateCode: code,
      city: value.city,
      county: value.county,
      postalCode: value.postalCode,
    });
    onChange(built);
    if (recommendedPreset === "custom_us" && code) {
      setCustomizeOpen(true);
    }
  }

  function updateField<K extends keyof UsTenantTaxSettings>(
    key: K,
    nextVal: UsTenantTaxSettings[K],
  ) {
    const updated: UsTenantTaxSettings = { ...value, [key]: nextVal };
    updated.activeGroup = {
      ...value.activeGroup,
      stateCode: updated.stateCode,
      city: updated.city,
      county: updated.county,
      postalCode: updated.postalCode,
      sourcingRule: updated.sourcingRule,
      presetKey: updated.presetKey,
      combinedRate: computeCombinedRate(value.activeGroup.components),
    };
    onChange(updated);
  }

  function applyPreset(presetKey: string) {
    const built = buildUsTaxSettingsFromPreset(presetKey, {
      city: value.city,
      county: value.county,
      postalCode: value.postalCode,
      ...(presetKey === "custom_us" && value.stateCode ? { stateCode: value.stateCode } : {}),
    });
    onChange(built);
    if (presetKey === "custom_us") {
      setCustomizeOpen(true);
    }
  }

  function updateComponents(nextComponents: UsTaxComponent[]) {
    const nextCombined = computeCombinedRate(nextComponents);
    onChange({
      ...value,
      presetKey: "custom_us",
      activeGroup: {
        ...value.activeGroup,
        presetKey: "custom_us",
        combinedRate: nextCombined,
        components: nextComponents,
      },
    });
  }

  function handleComponentChange(id: string, patch: Partial<UsTaxComponent>) {
    updateComponents(components.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  function addComponent() {
    const next: UsTaxComponent = {
      id: `comp-${Date.now()}-${components.length + 1}`,
      componentType: "SPECIAL_DISTRICT",
      label: "Local District Tax",
      ratePercent: 0,
      isActive: true,
      sortOrder: components.length + 1,
    };
    updateComponents([...components, next]);
  }

  function removeComponent(id: string) {
    updateComponents(components.filter((c) => c.id !== id));
  }

  return (
    <div className={cn("space-y-3.5", !compact && "pt-2")}>
      {/* Simple live summary card */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-primary/5 p-4">
        <div className="min-w-0 space-y-0.5">
          <span className="block text-xs font-medium text-muted-foreground">Total sales tax</span>
          <span className="block font-mono text-2xl font-bold tabular-nums text-primary">
            {formatUsRatePercent(combinedRate)}
          </span>
          <span className="block text-xs text-muted-foreground">
            Added on top of prices at checkout · {sourcingSummary}
          </span>
        </div>
        {activeSummaryParts.length > 0 && (
          <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{activeSummaryParts.join(" + ")}</span>
          </div>
        )}
      </div>

      {/* Essential everyday fields: State + optional City */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted-foreground">State</span>
          <select
            aria-label="U.S. State"
            value={value.stateCode}
            disabled={disabled}
            onChange={(e) => handleStateChange(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="">Choose your state...</option>
            {US_STATES.map((st) => (
              <option key={st.code} value={st.code}>
                {st.name} ({st.code})
              </option>
            ))}
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-muted-foreground">City (optional)</span>
          <input
            type="text"
            value={value.city}
            disabled={disabled}
            onChange={(e) => updateField("city", e.target.value)}
            placeholder="e.g. Austin"
            className="min-h-[44px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>
      </div>

      {/* One-click friendly starter presets */}
      <div className="space-y-2">
        <span className="block text-xs font-medium text-muted-foreground">
          Quick start (pick a sample rate)
        </span>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {US_TAX_PRESETS.map((preset) => {
            const active = value.presetKey === preset.key;
            const friendly = FRIENDLY_PRESET_LABELS[preset.key] ?? {
              title: preset.label,
              subtitle: preset.shortDescription,
            };
            return (
              <button
                key={preset.key}
                type="button"
                disabled={disabled}
                onClick={() => applyPreset(preset.key)}
                className={cn(
                  "rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60",
                  active
                    ? "border-primary bg-primary/8 text-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted/40",
                )}
              >
                <span className="block text-xs font-semibold leading-snug">{friendly.title}</span>
                <span className="mt-0.5 block text-[11px] text-muted-foreground">
                  {friendly.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Collapsed Customize Rates & Advanced Options */}
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <button
          type="button"
          aria-expanded={customizeOpen}
          onClick={() => setCustomizeOpen((v) => !v)}
          className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-muted/30"
        >
          <div className="min-w-0">
            <span className="block text-xs font-semibold text-foreground">
              Customize rates &amp; advanced options
            </span>
            <span className="block text-[11px] text-muted-foreground">
              Edit State, County, City, or District rates, ZIP code, and where tax is calculated
            </span>
          </div>
          {customizeOpen ? (
            <ChevronUp className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          )}
        </button>

        {customizeOpen && (
          <div className="space-y-4 border-t border-border p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block space-y-1 sm:col-span-3">
                <span className="text-xs font-medium text-muted-foreground">
                  Where should tax be calculated?
                </span>
                <select
                  aria-label="Sales tax sourcing rule"
                  value={value.sourcingRule}
                  disabled={disabled}
                  onChange={(e) => updateField("sourcingRule", e.target.value as UsSourcingRule)}
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <option value="ORIGIN">At my store location (in-store sales, TX, etc.)</option>
                  <option value="DESTINATION">
                    At the customer&apos;s shipping address (shipped orders)
                  </option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">County (optional)</span>
                <input
                  type="text"
                  value={value.county}
                  disabled={disabled}
                  onChange={(e) => updateField("county", e.target.value)}
                  placeholder="e.g. Travis"
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">ZIP (optional)</span>
                <input
                  type="text"
                  value={value.postalCode}
                  disabled={disabled}
                  onChange={(e) => updateField("postalCode", e.target.value)}
                  placeholder="78701"
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-muted-foreground">Label</span>
                <input
                  type="text"
                  value={value.activeGroup.name}
                  disabled={disabled}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      activeGroup: { ...value.activeGroup, name: e.target.value },
                    })
                  }
                  placeholder="e.g. Austin Retail"
                  className="min-h-[42px] w-full rounded-xl border border-border bg-[hsl(var(--input-bg))] px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </label>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <span className="block text-xs font-medium text-muted-foreground">
                Tax rate breakdown
              </span>
              {components.map((comp) => (
                <div
                  key={comp.id}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-muted/15 p-2.5 sm:grid-cols-12 sm:items-center"
                >
                  <select
                    aria-label="Component level"
                    value={comp.componentType}
                    disabled={disabled}
                    onChange={(e) =>
                      handleComponentChange(comp.id, {
                        componentType: e.target.value as UsComponentType,
                      })
                    }
                    className="min-h-[40px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-2.5 text-xs font-medium text-foreground sm:col-span-3"
                  >
                    {COMPONENT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {US_COMPONENT_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    aria-label="Component label"
                    value={comp.label}
                    disabled={disabled}
                    onChange={(e) => handleComponentChange(comp.id, { label: e.target.value })}
                    placeholder="Name (e.g. City tax)"
                    className="min-h-[40px] rounded-lg border border-border bg-[hsl(var(--input-bg))] px-2.5 text-xs text-foreground sm:col-span-5"
                  />
                  <div className="flex items-center gap-1.5 sm:col-span-4">
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      max="100"
                      aria-label="Rate percentage"
                      value={Number.isFinite(comp.ratePercent) ? comp.ratePercent : 0}
                      disabled={disabled}
                      onChange={(e) =>
                        handleComponentChange(comp.id, {
                          ratePercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        })
                      }
                      className="min-h-[40px] w-full rounded-lg border border-border bg-[hsl(var(--input-bg))] px-2.5 font-mono text-xs tabular-nums text-foreground"
                    />
                    <span className="shrink-0 text-xs font-semibold text-muted-foreground">%</span>
                    <button
                      type="button"
                      aria-label={`Remove ${comp.label}`}
                      disabled={disabled || components.length <= 1}
                      onClick={() => removeComponent(comp.id)}
                      className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:text-destructive disabled:opacity-40"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={addComponent}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  Add another tax
                </button>
                <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                  Total: {formatUsRatePercent(combinedRate)}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Calm compliance note */}
      <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/25 px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>{US_COMPLIANCE_DISCLAIMER}</span>
      </div>
    </div>
  );
}
