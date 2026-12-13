/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Globe2, Lock, Plus, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { PortalErrorState } from "@/components/portal-states";
import {
  adminGetCountryPacks,
  adminPublishRuleVersion,
  adminSaveHostedEisFlag,
} from "@/lib/tax/admin.functions";
import type { TaxCategory } from "@/lib/tax/types";
import { useAdminSession } from "@/lib/use-admin-session";

export const Route = createFileRoute("/_authenticated/admin/country-packs")({
  component: AdminCountryPacksPage,
});

function AdminCountryPacksPage() {
  const qc = useQueryClient();
  const { capabilities } = useAdminSession();
  const canManageCountryPacks = capabilities.canManageCountryPacks;
  const query = useQuery({
    queryKey: ["admin", "country-packs"],
    queryFn: () => adminGetCountryPacks(),
  });

  const [selectedCountry, setSelectedCountry] = useState("PH");
  const [busy, setBusy] = useState(false);

  // Versioned rule form
  const [ruleGroupKey, setRuleGroupKey] = useState("ph_pt_3");
  const [ruleCode, setRuleCode] = useState("PT3");
  const [ruleName, setRuleName] = useState("Percentage Tax Non-VAT (3%)");
  const [ruleRate, setRuleRate] = useState("3");
  const [ruleCategory, setRuleCategory] = useState<TaxCategory>("output_tax");
  const [ruleValidFrom, setRuleValidFrom] = useState(new Date().toISOString().slice(0, 10));
  const [ruleNote, setRuleNote] = useState("Verify against current BIR issuances");

  // RMC 110-2026 Hosted EIS Provider Flag
  const [hostedEnabled, setHostedEnabled] = useState(false);
  const [accreditationStatus, setAccreditationStatus] = useState<
    "not_accredited" | "application_pending" | "accredited"
  >("not_accredited");
  const [complianceNote, setComplianceNote] = useState(
    "Verify against BIR RMC 110-2026 accreditation requirements before offering hosted e-invoicing to tenants.",
  );

  useEffect(() => {
    if (query.data?.hostedEis) {
      setHostedEnabled(!!query.data.hostedEis.hosted_eis_provider_mode);
      setAccreditationStatus(query.data.hostedEis.accreditation_status ?? "not_accredited");
      if (query.data.hostedEis.compliance_note) {
        setComplianceNote(query.data.hostedEis.compliance_note);
      }
    }
  }, [query.data?.hostedEis]);

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Country Packs" backTo="/admin" />
        <ShopLoadingState label="Loading platform country tax packs..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Country Packs" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const packs = (query.data?.packs ?? []) as any[];
  const regimes = (query.data?.regimes ?? []) as any[];
  const rules = (query.data?.rules ?? []) as any[];

  const countryRegimes = regimes.filter(
    (r) => (r.country_code ?? r.countryCode) === selectedCountry,
  );
  const regimeIds = new Set(countryRegimes.map((r) => r.id));
  const countryRules = rules.filter((r) => regimeIds.has(r.regime_id ?? r.regimeId));
  const activePack = packs.find((p) => (p.country_code ?? p.countryCode) === selectedCountry);

  async function handlePublishVersion() {
    const targetRegime = countryRegimes[0];
    if (!targetRegime) {
      toast.error("No regime selected.");
      return;
    }
    setBusy(true);
    try {
      await adminPublishRuleVersion({
        data: {
          regimeId: targetRegime.id,
          ruleGroupKey,
          code: ruleCode,
          name: ruleName,
          rate: Number(ruleRate),
          taxCategory: ruleCategory,
          scope: "both",
          appliesTo: "all",
          validFrom: ruleValidFrom,
          issuanceNote: ruleNote,
        },
      });
      await qc.invalidateQueries({ queryKey: ["admin", "country-packs"] });
      toast.success(
        `Published new version of ${ruleCode}. Historical rule versions remain intact.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not publish new rule version.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveHostedEis() {
    setBusy(true);
    try {
      await adminSaveHostedEisFlag({
        data: {
          hosted_eis_provider_mode: hostedEnabled,
          accreditation_status: accreditationStatus,
          compliance_note: complianceNote,
        },
      });
      await qc.invalidateQueries({ queryKey: ["admin", "country-packs"] });
      toast.success("RMC 110-2026 hosted e-invoicing flag saved.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save hosted EIS flag.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Country Tax Packs"
        subtitle="Platform-locked statutory presets (versioned on change, never edited in place)."
        backTo="/admin"
      />

      {!canManageCountryPacks && (
        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            Publishing new statutory tax rule versions or changing RMC 110-2026 hosted EIS flags
            requires <strong className="font-semibold text-foreground">Superadmin</strong> access.
          </span>
        </div>
      )}

      {/* Country selector pills */}
      <div className="flex flex-wrap gap-2">
        {packs.map((p) => {
          const code = p.country_code ?? p.countryCode;
          const active = code === selectedCountry;
          return (
            <button
              key={code}
              type="button"
              onClick={() => setSelectedCountry(code)}
              className={`h-10 rounded-full px-4 text-xs font-bold transition ${
                active
                  ? "bg-pill-active text-pill-active-foreground shadow-sm"
                  : "bg-card text-muted-foreground ring-1 ring-border hover:text-foreground"
              }`}
            >
              {p.country_name ?? p.countryName} ({code})
            </button>
          );
        })}
      </div>

      {activePack && (
        <GroupCard className="p-5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <IconTile tone="blue">
                <Globe2 className="size-5" />
              </IconTile>
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  {activePack.country_name ?? activePack.countryName} Pack (v
                  {activePack.version ?? 1})
                </h3>
                <span className="block text-xs text-muted-foreground">
                  Currency {activePack.currency_code ?? activePack.currencyCode} · Timezone{" "}
                  {activePack.timezone} · Adapter{" "}
                  {activePack.eis_adapter_key ?? activePack.eisAdapterKey}
                </span>
              </div>
            </div>
            <StatusPill tone="amber">Platform Locked</StatusPill>
          </div>
          <span className="block text-xs text-muted-foreground">
            {activePack.verification_disclaimer ?? activePack.verificationDisclaimer}
          </span>
        </GroupCard>
      )}

      {/* Versioned rules list */}
      <GroupCard>
        {countryRules.map((rule) => (
          <ListRow
            key={rule.id}
            leading={
              <span className="grid size-9 place-items-center rounded-xl bg-muted text-muted-foreground">
                <Lock className="size-4" />
              </span>
            }
            title={`${rule.code} · ${rule.name} (v${rule.version ?? 1})`}
            subtitle={`Effective ${rule.valid_from ?? rule.validFrom} · ${rule.issuance_note ?? rule.issuanceNote ?? ""}`}
            trailing={
              <StatusPill tone={rule.is_archived || rule.isArchived ? "slate" : "green"}>
                {rule.rate}% {rule.is_archived || rule.isArchived ? "Archived" : "Active"}
              </StatusPill>
            }
          />
        ))}
      </GroupCard>

      {/* Publish New Rule Version */}
      {canManageCountryPacks && (
        <GroupCard className="space-y-3 p-5">
          <h3 className="text-sm font-bold text-foreground">
            Publish new rule version ({selectedCountry})
          </h3>
          <span className="block text-xs text-muted-foreground">
            Increments the rule version and archives the previous active row; historical invoices
            stay bound to their snapped rule version.
          </span>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              value={ruleGroupKey}
              onChange={(e) => setRuleGroupKey(e.target.value)}
              placeholder="Rule group key (e.g. ph_vat_12)"
              className="h-10 rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
            />
            <input
              value={ruleCode}
              onChange={(e) => setRuleCode(e.target.value)}
              placeholder="Code (e.g. VAT12)"
              className="h-10 rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
            />
            <input
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Rule name"
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
            />
            <input
              type="number"
              step="0.01"
              value={ruleRate}
              onChange={(e) => setRuleRate(e.target.value)}
              placeholder="Rate %"
              className="h-10 rounded-xl border border-border bg-input-bg px-3 font-mono text-xs text-foreground"
            />
            <select
              value={ruleCategory}
              onChange={(e) => setRuleCategory(e.target.value as TaxCategory)}
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
            >
              <option value="output_tax">Output tax</option>
              <option value="input_tax">Input tax</option>
              <option value="statutory_discount">Statutory discount</option>
              <option value="exempt">Exempt</option>
              <option value="zero_rated">Zero-rated</option>
            </select>
            <input
              type="date"
              value={ruleValidFrom}
              onChange={(e) => setRuleValidFrom(e.target.value)}
              className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
            />
          </div>
          <input
            value={ruleNote}
            onChange={(e) => setRuleNote(e.target.value)}
            placeholder="Issuance reference note"
            className="h-10 w-full rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground"
          />
          <PrimaryButton inline disabled={busy} onClick={() => void handlePublishVersion()}>
            <Plus className="size-4" />
            Publish new version
          </PrimaryButton>
        </GroupCard>
      )}

      {/* RMC 110-2026 Hosted E-Invoicing Provider Accreditation Flag */}
      <GroupCard className="space-y-3 p-5 border-amber-500/30">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-amber-600" />
          <div>
            <h3 className="text-sm font-bold text-foreground">
              BIR RMC 110-2026 — Hosted E-Invoicing Provider Accreditation Flag
            </h3>
            <span className="block text-xs text-muted-foreground">
              BIR provider accreditation rules under RMC 110-2026 apply to hosted relay. Do not
              enable live hosted relay without completed BIR accreditation.
            </span>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              disabled={!canManageCountryPacks}
              checked={hostedEnabled}
              onChange={(e) => setHostedEnabled(e.target.checked)}
              className="accent-primary"
            />
            Hosted EIS relay mode enabled
          </label>
          <select
            disabled={!canManageCountryPacks}
            value={accreditationStatus}
            onChange={(e) =>
              setAccreditationStatus(
                e.target.value as "not_accredited" | "application_pending" | "accredited",
              )
            }
            className="h-10 rounded-xl border border-border bg-input-bg px-3 text-xs text-foreground disabled:opacity-60"
          >
            <option value="not_accredited">Not accredited (Default — Advisory only)</option>
            <option value="application_pending">BIR Accreditation application pending</option>
            <option value="accredited">Accredited EIS Provider</option>
          </select>
        </div>
        <textarea
          rows={2}
          disabled={!canManageCountryPacks}
          value={complianceNote}
          onChange={(e) => setComplianceNote(e.target.value)}
          className="w-full rounded-xl border border-border bg-input-bg p-3 text-xs text-foreground disabled:opacity-60"
        />
        {canManageCountryPacks && (
          <PrimaryButton inline disabled={busy} onClick={() => void handleSaveHostedEis()}>
            <ShieldCheck className="size-4" />
            Save hosted EIS compliance flag
          </PrimaryButton>
        )}
      </GroupCard>
    </PageStage>
  );
}
