import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Building2, CheckCircle2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  COMMON_CURRENCY_OPTIONS,
  COMMON_PAYROLL_COUNTRIES,
  createDefaultPackRegistry,
  deleteLegalEntity,
  listLegalEntitiesWithCounts,
  resolvePayrollRulesSectionVisibility,
  saveLegalEntity,
  type LegalEntitySummary,
} from "@/lib/payroll";
import { confirmLegalEntityCountryFn } from "@/lib/payroll-legal-entities.functions";
import {
  resolveDefaultLocaleForCountry,
  sanitizeIsoCountryCode,
} from "@/lib/payroll-entity-autosync";
import { cn } from "@/lib/utils";
import { GenericRulesetsPanel } from "./generic-rulesets-panel";

const UNSET_COUNTRY = "__UNSET__";

export function LegalEntitiesPanel({
  businessId,
  canManage,
  userRole,
  focusEntityId,
  fallbackBusinessName,
  fallbackCountry,
  fallbackCurrency,
  onEntitiesChanged,
}: {
  businessId: string | null;
  canManage: boolean;
  userRole?: string | null;
  focusEntityId?: string | null;
  fallbackBusinessName?: string;
  fallbackCountry?: string | null;
  fallbackCurrency?: string;
  onEntitiesChanged?: (entities: LegalEntitySummary[]) => void;
}) {
  const [entities, setEntities] = useState<LegalEntitySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<LegalEntitySummary | null>(null);
  const [code, setCode] = useState("");
  const [legalName, setLegalName] = useState("");
  const [countryCode, setCountryCode] = useState(UNSET_COUNTRY);
  const [currencyCode, setCurrencyCode] = useState("PHP");
  const [locale, setLocale] = useState("en-PH");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);

  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [quickCountry, setQuickCountry] = useState<Record<string, string>>({});
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const packRegistry = createDefaultPackRegistry();

  const reload = useCallback(async () => {
    if (!businessId || !hasConfiguredSupabaseEnv()) {
      setEntities([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const list = await listLegalEntitiesWithCounts(db as never, businessId);
      setEntities(list);
      onEntitiesChanged?.(list);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load legal entities.");
    } finally {
      setLoading(false);
    }
  }, [businessId, onEntitiesChanged]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const openCreate = () => {
    const isFirstEntity = entities.length === 0;
    const defaultCountry = isFirstEntity ? sanitizeIsoCountryCode(fallbackCountry) : null;
    const countryMeta = defaultCountry
      ? COMMON_PAYROLL_COUNTRIES.find((c) => c.code === defaultCountry)
      : undefined;
    setEditing(null);
    setCode(isFirstEntity ? "DEFAULT" : "");
    setLegalName(isFirstEntity ? fallbackBusinessName || "" : "");
    setCountryCode(defaultCountry ?? UNSET_COUNTRY);
    setCurrencyCode(countryMeta?.defaultCurrency || fallbackCurrency || "PHP");
    setLocale(
      countryMeta?.defaultLocale || resolveDefaultLocaleForCountry(defaultCountry) || "en-PH",
    );
    setIsDefault(isFirstEntity);
    setDialogOpen(true);
  };

  const openEdit = (entity: LegalEntitySummary) => {
    setEditing(entity);
    setCode(entity.code);
    setLegalName(entity.legalName);
    setCountryCode(entity.countryCode ?? UNSET_COUNTRY);
    setCurrencyCode(entity.currencyCode ?? fallbackCurrency ?? "PHP");
    setLocale(entity.locale ?? "en-US");
    setIsDefault(entity.isDefault);
    setDialogOpen(true);
  };

  const handleCountryChange = (next: string) => {
    setCountryCode(next);
    const meta = COMMON_PAYROLL_COUNTRIES.find((c) => c.code === next);
    if (meta && !editing) {
      setCurrencyCode(meta.defaultCurrency);
      setLocale(meta.defaultLocale);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId) return;
    setSaving(true);
    try {
      await saveLegalEntity(db as never, {
        id: editing?.id ?? null,
        businessId,
        code,
        legalName,
        countryCode: countryCode === UNSET_COUNTRY ? null : countryCode,
        currencyCode: currencyCode || null,
        locale: locale.trim() || null,
        isDefault,
      });
      toast.success(editing ? "Updated legal entity." : "Created legal entity.");
      setDialogOpen(false);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save legal entity.");
    } finally {
      setSaving(false);
    }
  };

  const handleQuickConfirmCountry = async (entity: LegalEntitySummary) => {
    if (!businessId) return;
    const picked = quickCountry[entity.id];
    if (!picked) {
      toast.error("Select a payroll country first.");
      return;
    }
    const meta = COMMON_PAYROLL_COUNTRIES.find((c) => c.code === picked);
    setConfirmingId(entity.id);
    try {
      await confirmLegalEntityCountryFn({
        data: {
          businessId,
          legalEntityId: entity.id,
          countryCode: picked,
          ...(entity.currencyCode
            ? {}
            : meta?.defaultCurrency
              ? { currencyCode: meta.defaultCurrency }
              : {}),
          ...(entity.locale ? {} : meta?.defaultLocale ? { locale: meta.defaultLocale } : {}),
        },
      });
      toast.success(`Confirmed payroll country (${picked}) for ${entity.legalName}.`);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not confirm payroll country.");
    } finally {
      setConfirmingId(null);
    }
  };

  const handleDelete = async (entity: LegalEntitySummary) => {
    if (!businessId) return;
    setDeletingId(entity.id);
    try {
      await deleteLegalEntity(db as never, businessId, entity.id);
      toast.success(`Deleted legal entity ${entity.legalName}.`);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete legal entity.");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-foreground">
            Legal Entities &amp; Payroll Country
          </h2>
          <p className="text-xs text-muted-foreground">
            Country, currency, and display locale resolve statutory payroll rules per employing
            entity.
          </p>
        </div>
        {canManage ? (
          <Button type="button" size="sm" onClick={openCreate}>
            <Plus className="mr-1.5 size-3.5" />
            Add entity
          </Button>
        ) : null}
      </div>

      {loadError ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          {loadError}
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
          Loading legal entities...
        </div>
      ) : entities.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-6 text-center">
          <Building2 className="mx-auto size-6 text-muted-foreground" />
          <p className="mt-2 text-sm font-semibold text-foreground">
            No legal entities configured yet
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Add your employing legal entity and confirm its payroll country to enable automatic
            statutory rules.
          </p>
          {canManage ? (
            <Button type="button" size="sm" className="mt-4" onClick={openCreate}>
              <Plus className="mr-1.5 size-3.5" />
              Create primary entity
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3">
          {entities.map((entity) => {
            const hasPack = entity.countryCode ? packRegistry.has(entity.countryCode) : false;
            const rulesVisibility = resolvePayrollRulesSectionVisibility({
              countryCode: entity.countryCode,
              hasRealPack: hasPack,
              role: userRole,
            });
            const isFocused = Boolean(focusEntityId && focusEntityId === entity.id);
            const matchedCountryName =
              COMMON_PAYROLL_COUNTRIES.find((c) => c.code === entity.countryCode)?.name ||
              entity.countryCode ||
              "";
            return (
              <div
                key={entity.id}
                className={cn(
                  "rounded-xl border bg-card p-4 space-y-3",
                  entity.needsCountryConfirmation
                    ? "border-amber-500/50"
                    : isFocused
                      ? "border-primary/60"
                      : "border-border",
                )}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">{entity.legalName}</span>
                      <Badge variant="outline" className="text-xs font-mono">
                        {entity.code}
                      </Badge>
                      {entity.isDefault ? (
                        <Badge variant="secondary" className="text-xs">
                          Default
                        </Badge>
                      ) : null}
                      {entity.needsCountryConfirmation ? (
                        <Badge className="border-0 bg-amber-500/15 text-xs text-amber-800 dark:text-amber-300">
                          <AlertTriangle className="mr-1 size-3" />
                          Country unconfirmed
                        </Badge>
                      ) : (
                        <Badge className="border-0 bg-emerald-500/15 text-xs text-emerald-700 dark:text-emerald-300">
                          <CheckCircle2 className="mr-1 size-3" />
                          {entity.countryCode}
                          {hasPack ? " · Pack ready" : " · Manual/Off only"}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Currency:{" "}
                      <strong className="text-foreground">
                        {entity.currencyCode || fallbackCurrency || "Unset"}
                      </strong>
                      {" · "}Locale:{" "}
                      <strong className="text-foreground">{entity.locale || "Default"}</strong>
                      {" · "}Employees:{" "}
                      <strong className="text-foreground">{entity.employmentCount}</strong>
                      {entity.taxIdLast4 ? ` · Tax ID: ${entity.taxIdLast4}` : ""}
                    </p>
                  </div>

                  {canManage ? (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openEdit(entity)}
                      >
                        <Pencil className="mr-1.5 size-3.5" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={entity.employmentCount > 0 || deletingId === entity.id}
                        title={
                          entity.employmentCount > 0
                            ? "Reassign employees before deleting this legal entity."
                            : "Delete legal entity"
                        }
                        onClick={() => void handleDelete(entity)}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {entity.needsCountryConfirmation && canManage ? (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5">
                    <Select
                      value={quickCountry[entity.id] ?? ""}
                      onValueChange={(v) =>
                        setQuickCountry((prev) => ({ ...prev, [entity.id]: v }))
                      }
                    >
                      <SelectTrigger className="h-8 w-56 bg-card text-xs">
                        <SelectValue placeholder="Select payroll country..." />
                      </SelectTrigger>
                      <SelectContent>
                        {COMMON_PAYROLL_COUNTRIES.map((c) => (
                          <SelectItem key={c.code} value={c.code}>
                            {c.name} ({c.code}){packRegistry.has(c.code) ? "" : " — Manual/Off"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 text-xs"
                      disabled={!quickCountry[entity.id] || confirmingId === entity.id}
                      onClick={() => void handleQuickConfirmCountry(entity)}
                    >
                      {confirmingId === entity.id ? "Confirming..." : "Confirm payroll country"}
                    </Button>
                  </div>
                ) : null}

                {rulesVisibility === "built_in_pack" && entity.countryCode ? (
                  <p className="rounded-lg border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                    Statutory rules provided by the{" "}
                    <strong className="text-foreground">{matchedCountryName}</strong> pack.
                  </p>
                ) : null}

                {(rulesVisibility === "admin_builder" || rulesVisibility === "read_only_summary") &&
                entity.countryCode ? (
                  <GenericRulesetsPanel
                    businessId={businessId}
                    legalEntityId={entity.id}
                    countryCode={entity.countryCode}
                    currencyCode={entity.currencyCode || fallbackCurrency || "USD"}
                    locale={entity.locale}
                    canEdit={rulesVisibility === "admin_builder" && canManage}
                    isFocused={isFocused}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Legal Entity" : "New Legal Entity"}</DialogTitle>
            <DialogDescription>
              Configure the employing entity&apos;s payroll country, currency, and formatting
              locale.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="le-code" className="text-xs">
                  Entity Code
                </Label>
                <Input
                  id="le-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="DEFAULT"
                  maxLength={32}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="le-country" className="text-xs">
                  Payroll Country
                </Label>
                <Select value={countryCode} onValueChange={handleCountryChange}>
                  <SelectTrigger id="le-country">
                    <SelectValue placeholder="Unconfirmed" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNSET_COUNTRY}>Unconfirmed (Auto blocked)</SelectItem>
                    {COMMON_PAYROLL_COUNTRIES.map((c) => (
                      <SelectItem key={c.code} value={c.code}>
                        {c.name} ({c.code}){packRegistry.has(c.code) ? "" : " — Manual/Off"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="le-name" className="text-xs">
                Legal Name
              </Label>
              <Input
                id="le-name"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Acme Retail Inc."
                maxLength={160}
                required
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="le-currency" className="text-xs">
                  Currency (ISO-4217)
                </Label>
                <Select value={currencyCode} onValueChange={setCurrencyCode}>
                  <SelectTrigger id="le-currency">
                    <SelectValue placeholder="Select currency" />
                  </SelectTrigger>
                  <SelectContent>
                    {COMMON_CURRENCY_OPTIONS.map((cc) => (
                      <SelectItem key={cc} value={cc}>
                        {cc}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="le-locale" className="text-xs">
                  Display Locale (BCP-47)
                </Label>
                <Input
                  id="le-locale"
                  value={locale}
                  onChange={(e) => setLocale(e.target.value)}
                  placeholder="en-PH"
                  maxLength={24}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="rounded border-border"
              />
              Primary / default legal entity for this workspace
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : editing ? "Save changes" : "Create entity"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
