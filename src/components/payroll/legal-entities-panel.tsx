import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { db } from "@/lib/db";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  getAllCountryOptions,
  getAllCurrencyOptions,
  type CountryCatalogEntry,
  type CurrencyCatalogEntry,
} from "@/lib/locale-catalog";
import {
  COMMON_PAYROLL_COUNTRIES,
  createDefaultPackRegistry,
  deleteLegalEntity,
  listLegalEntitiesWithCounts,
  resolvePayrollRulesSectionVisibility,
  saveLegalEntity,
  type LegalEntitySummary,
} from "@/lib/payroll";
import {
  resolveDefaultLocaleForCountry,
  sanitizeIsoCountryCode,
} from "@/lib/payroll-entity-autosync";
import { confirmLegalEntityCountryFn } from "@/lib/payroll-legal-entities.functions";
import { cn } from "@/lib/utils";
import { GenericRulesetsPanel } from "./generic-rulesets-panel";

const UNSET_COUNTRY = "__UNSET__";

export interface PayrollCountryOption {
  code: string;
  name: string;
  defaultCurrency: string;
  defaultLocale: string;
  hasPack: boolean;
  isPinned: boolean;
}

const PINNED_PAYROLL_COUNTRY_CODES = new Set(COMMON_PAYROLL_COUNTRIES.map((c) => c.code));
const COMMON_LOCALE_BY_CODE = new Map(
  COMMON_PAYROLL_COUNTRIES.map((c) => [c.code, c.defaultLocale]),
);
const COMMON_CURRENCY_BY_CODE = new Map(
  COMMON_PAYROLL_COUNTRIES.map((c) => [c.code, c.defaultCurrency]),
);

function buildCountryCatalog(hasPackFn: (code: string) => boolean): PayrollCountryOption[] {
  const fromCatalog: CountryCatalogEntry[] = getAllCountryOptions();
  const seen = new Set<string>();
  const options: PayrollCountryOption[] = [];

  for (const entry of fromCatalog) {
    const code = entry.code.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code) || seen.has(code)) continue;
    seen.add(code);
    options.push({
      code,
      name: entry.name,
      defaultCurrency: COMMON_CURRENCY_BY_CODE.get(code) ?? entry.defaultCurrency,
      defaultLocale:
        COMMON_LOCALE_BY_CODE.get(code) ?? resolveDefaultLocaleForCountry(code) ?? `en-${code}`,
      hasPack: hasPackFn(code),
      isPinned: PINNED_PAYROLL_COUNTRY_CODES.has(code),
    });
  }

  for (const c of COMMON_PAYROLL_COUNTRIES) {
    if (seen.has(c.code)) continue;
    seen.add(c.code);
    options.push({
      code: c.code,
      name: c.name,
      defaultCurrency: c.defaultCurrency,
      defaultLocale: c.defaultLocale,
      hasPack: hasPackFn(c.code),
      isPinned: true,
    });
  }

  options.sort((a, b) => a.name.localeCompare(b.name));
  return options;
}

interface ComboboxChoice {
  value: string;
  label: string;
  meta?: string;
  keywords: string;
}

function SearchableCatalogSelect({
  id,
  value,
  placeholder,
  searchPlaceholder,
  emptyLabel,
  primaryGroupLabel,
  primaryItems,
  secondaryGroupLabel,
  secondaryItems,
  unsetItem,
  disabled,
  className,
  onSelect,
}: {
  id?: string;
  value: string;
  placeholder: string;
  searchPlaceholder: string;
  emptyLabel: string;
  primaryGroupLabel?: string;
  primaryItems: ComboboxChoice[];
  secondaryGroupLabel?: string;
  secondaryItems?: ComboboxChoice[];
  unsetItem?: ComboboxChoice;
  disabled?: boolean;
  className?: string;
  onSelect: (nextValue: string) => void;
}) {
  const [open, setOpen] = useState(false);

  const selectedLabel = useMemo(() => {
    if (unsetItem && value === unsetItem.value) return unsetItem.label;
    const hit =
      primaryItems.find((item) => item.value === value) ??
      secondaryItems?.find((item) => item.value === value);
    return hit?.label ?? (value && value !== UNSET_COUNTRY ? value : "");
  }, [primaryItems, secondaryItems, unsetItem, value]);

  const handleChoose = (next: string) => {
    onSelect(next);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen} modal={false}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            "w-full justify-between gap-2 bg-card px-3 font-normal text-foreground",
            !selectedLabel && "text-muted-foreground",
            className,
          )}
        >
          <span className="truncate">{selectedLabel || placeholder}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        collisionPadding={12}
        className="z-[60] w-[min(22rem,calc(100vw-2rem))] rounded-xl p-0 shadow-xl"
      >
        <Command>
          <CommandInput placeholder={searchPlaceholder} className="h-10 text-xs" />
          <CommandList className="max-h-64 overscroll-contain" onWheel={(e) => e.stopPropagation()}>
            <CommandEmpty className="py-5 text-xs text-muted-foreground">{emptyLabel}</CommandEmpty>
            {unsetItem ? (
              <CommandGroup>
                <CommandItem
                  value={`${unsetItem.value} ${unsetItem.keywords}`}
                  onSelect={() => handleChoose(unsetItem.value)}
                  className="text-xs"
                >
                  <Check
                    className={cn(
                      "size-3.5 shrink-0 text-primary",
                      value === unsetItem.value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="truncate">{unsetItem.label}</span>
                </CommandItem>
              </CommandGroup>
            ) : null}
            <CommandGroup heading={primaryGroupLabel}>
              {primaryItems.map((item) => (
                <CommandItem
                  key={item.value}
                  value={`${item.value} ${item.keywords}`}
                  onSelect={() => handleChoose(item.value)}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Check
                      className={cn(
                        "size-3.5 shrink-0 text-primary",
                        value === item.value ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {item.meta ? (
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {item.meta}
                    </span>
                  ) : null}
                </CommandItem>
              ))}
            </CommandGroup>
            {secondaryItems && secondaryItems.length > 0 ? (
              <CommandGroup heading={secondaryGroupLabel}>
                {secondaryItems.map((item) => (
                  <CommandItem
                    key={item.value}
                    value={`${item.value} ${item.keywords}`}
                    onSelect={() => handleChoose(item.value)}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Check
                        className={cn(
                          "size-3.5 shrink-0 text-primary",
                          value === item.value ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {item.meta ? (
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        {item.meta}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function LegalEntitiesPanel({
  businessId,
  canManage,
  userRole,
  focusEntityId,
  fallbackBusinessName,
  fallbackCountry,
  fallbackCurrency,
  entities: controlledEntities,
  loading: controlledLoading,
  loadError: controlledLoadError,
  onRetry,
  onEntitiesChanged,
  onMutated,
}: {
  businessId: string | null;
  canManage: boolean;
  userRole?: string | null;
  focusEntityId?: string | null;
  fallbackBusinessName?: string;
  fallbackCountry?: string | null;
  fallbackCurrency?: string;
  entities?: LegalEntitySummary[];
  loading?: boolean;
  loadError?: string | null;
  onRetry?: () => void;
  onEntitiesChanged?: (entities: LegalEntitySummary[]) => void;
  onMutated?: () => Promise<void> | void;
}) {
  const isControlled = controlledEntities !== undefined;

  const [internalEntities, setInternalEntities] = useState<LegalEntitySummary[]>([]);
  const [internalLoading, setInternalLoading] = useState(!isControlled);
  const [internalLoadError, setInternalLoadError] = useState<string | null>(null);

  const entities = isControlled ? controlledEntities : internalEntities;
  const loading = isControlled ? Boolean(controlledLoading) : internalLoading;
  const loadError = isControlled ? (controlledLoadError ?? null) : internalLoadError;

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
  const [deleteTarget, setDeleteTarget] = useState<LegalEntitySummary | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const packRegistry = useMemo(() => createDefaultPackRegistry(), []);

  const countryCatalog = useMemo(
    () => buildCountryCatalog((cc) => packRegistry.has(cc)),
    [packRegistry],
  );
  const countryByCode = useMemo(
    () => new Map(countryCatalog.map((c) => [c.code, c])),
    [countryCatalog],
  );

  const { pinnedCountryChoices, allCountryChoices } = useMemo(() => {
    const toChoice = (c: PayrollCountryOption): ComboboxChoice => ({
      value: c.code,
      label: `${c.name} (${c.code})`,
      meta: c.hasPack ? "Pack" : "Custom",
      keywords: `${c.name} ${c.code} ${c.defaultCurrency} ${c.defaultLocale}`,
    });
    return {
      pinnedCountryChoices: countryCatalog.filter((c) => c.isPinned).map(toChoice),
      allCountryChoices: countryCatalog.filter((c) => !c.isPinned).map(toChoice),
    };
  }, [countryCatalog]);

  const currencyChoices = useMemo<ComboboxChoice[]>(() => {
    const catalog: CurrencyCatalogEntry[] = getAllCurrencyOptions();
    return catalog.map((cur) => ({
      value: cur.code,
      label: `${cur.code} — ${cur.name}`,
      meta: cur.symbol !== cur.code ? cur.symbol : undefined,
      keywords: `${cur.code} ${cur.name} ${cur.symbol}`,
    }));
  }, []);

  const reload = useCallback(async () => {
    if (!businessId || !hasConfiguredSupabaseEnv()) {
      if (!isControlled) {
        setInternalEntities([]);
        setInternalLoading(false);
      }
      return;
    }
    if (!isControlled) {
      setInternalLoading(true);
      setInternalLoadError(null);
    }
    try {
      const list = await listLegalEntitiesWithCounts(db as never, businessId);
      if (!isControlled) {
        setInternalEntities(list);
      }
      onEntitiesChanged?.(list);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not load legal entities.";
      if (!isControlled) {
        setInternalLoadError(message);
      } else {
        toast.error(message);
      }
    } finally {
      if (!isControlled) {
        setInternalLoading(false);
      }
    }
  }, [businessId, isControlled, onEntitiesChanged]);

  useEffect(() => {
    if (isControlled) return;
    void reload();
  }, [isControlled, reload]);

  const refreshAfterMutation = useCallback(async () => {
    if (onMutated) {
      await onMutated();
      return;
    }
    await reload();
  }, [onMutated, reload]);

  const openCreate = () => {
    const isFirstEntity = entities.length === 0;
    const defaultCountry = isFirstEntity ? sanitizeIsoCountryCode(fallbackCountry) : null;
    const countryMeta = defaultCountry ? countryByCode.get(defaultCountry) : undefined;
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
    const countryMeta = entity.countryCode ? countryByCode.get(entity.countryCode) : undefined;
    setEditing(entity);
    setCode(entity.code);
    setLegalName(entity.legalName);
    setCountryCode(entity.countryCode ?? UNSET_COUNTRY);
    setCurrencyCode(
      entity.currencyCode ?? countryMeta?.defaultCurrency ?? fallbackCurrency ?? "PHP",
    );
    setLocale(entity.locale ?? countryMeta?.defaultLocale ?? "en-US");
    setIsDefault(entity.isDefault);
    setDialogOpen(true);
  };

  const handleCountryChange = (next: string) => {
    setCountryCode(next);
    if (next === UNSET_COUNTRY) return;
    const meta = countryByCode.get(next);
    if (!meta) return;
    if (!editing) {
      setCurrencyCode(meta.defaultCurrency);
      setLocale(meta.defaultLocale);
    } else {
      if (!currencyCode.trim()) setCurrencyCode(meta.defaultCurrency);
      if (!locale.trim()) setLocale(meta.defaultLocale);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId) return;
    if (!hasConfiguredSupabaseEnv()) {
      toast.error("Supabase is not configured. Legal entities require a connected database.");
      return;
    }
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
        existingEmploymentCount: editing?.employmentCount ?? 0,
      });
      toast.success(editing ? "Updated legal entity." : "Created legal entity.");
      setDialogOpen(false);
      await refreshAfterMutation();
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
    const meta = countryByCode.get(picked);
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
      setQuickCountry((prev) => {
        const next = { ...prev };
        delete next[entity.id];
        return next;
      });
      await refreshAfterMutation();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not confirm payroll country.");
    } finally {
      setConfirmingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!businessId || !deleteTarget) return;
    const target = deleteTarget;
    setDeletingId(target.id);
    try {
      await deleteLegalEntity(db as never, businessId, target.id);
      toast.success(`Deleted legal entity ${target.legalName}.`);
      setDeleteTarget(null);
      await refreshAfterMutation();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete legal entity.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleRetryClick = () => {
    if (onRetry) {
      onRetry();
      return;
    }
    void reload();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-foreground">
            Legal Entities &amp; Payroll Country
          </h2>
          <p className="text-xs text-muted-foreground">
            Country, currency, and display locale resolve statutory payroll rules per employing
            entity.
          </p>
        </div>
        {canManage && hasConfiguredSupabaseEnv() ? (
          <Button type="button" size="sm" onClick={openCreate}>
            <Plus className="mr-1.5 size-3.5" />
            Add entity
          </Button>
        ) : null}
      </div>

      {!hasConfiguredSupabaseEnv() ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
          Supabase is not configured in this environment. Connect Supabase to load and save legal
          entities and payroll countries.
        </div>
      ) : null}

      {loadError ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
          <span className="min-w-0">{loadError}</span>
          <Button type="button" size="sm" variant="outline" onClick={handleRetryClick}>
            <RefreshCw className="mr-1.5 size-3.5" />
            Retry
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="rounded-xl border border-border bg-card p-6 text-center text-xs text-muted-foreground">
          Loading legal entities...
        </div>
      ) : entities.length === 0 ? (
        !loadError ? (
          <div className="rounded-xl border border-dashed border-border bg-card p-6 text-center">
            <Building2 className="mx-auto size-6 text-muted-foreground" />
            <p className="mt-2 text-sm font-semibold text-foreground">
              No legal entities configured yet
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Add your employing legal entity and confirm its payroll country to enable automatic
              statutory rules.
            </p>
            {canManage && hasConfiguredSupabaseEnv() ? (
              <Button type="button" size="sm" className="mt-4" onClick={openCreate}>
                <Plus className="mr-1.5 size-3.5" />
                Create primary entity
              </Button>
            ) : null}
          </div>
        ) : null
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
              (entity.countryCode ? countryByCode.get(entity.countryCode)?.name : undefined) ||
              entity.countryCode ||
              "";
            return (
              <div
                key={entity.id}
                className={cn(
                  "space-y-3 rounded-xl border bg-card p-4",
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
                      <span className="break-words font-semibold text-foreground">
                        {entity.legalName}
                      </span>
                      <Badge variant="outline" className="font-mono text-xs">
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
                          {hasPack ? " · Pack ready" : " · Custom / manual rules"}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Country:{" "}
                      <strong className="text-foreground">
                        {matchedCountryName || "Unconfirmed"}
                      </strong>
                      {" · "}Currency:{" "}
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
                    <div className="flex shrink-0 items-center gap-1.5">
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
                        aria-label={`Delete ${entity.legalName}`}
                        disabled={entity.employmentCount > 0 || deletingId === entity.id}
                        title={
                          entity.employmentCount > 0
                            ? "Reassign employees before deleting this legal entity."
                            : "Delete legal entity"
                        }
                        onClick={() => setDeleteTarget(entity)}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ) : null}
                </div>

                {entity.needsCountryConfirmation && canManage ? (
                  <div className="flex flex-col gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                    <div className="w-full sm:w-64">
                      <SearchableCatalogSelect
                        value={quickCountry[entity.id] ?? ""}
                        placeholder="Select payroll country..."
                        searchPlaceholder="Search country or code..."
                        emptyLabel="No matching country found."
                        primaryGroupLabel="Popular & pack-ready"
                        primaryItems={pinnedCountryChoices}
                        secondaryGroupLabel="All countries (A–Z)"
                        secondaryItems={allCountryChoices}
                        className="h-9 text-xs"
                        onSelect={(v) => setQuickCountry((prev) => ({ ...prev, [entity.id]: v }))}
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="h-9 w-full text-xs sm:w-auto"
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

      {/* Create / Edit Dialog */}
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
                <SearchableCatalogSelect
                  id="le-country"
                  value={countryCode}
                  placeholder="Unconfirmed (Auto blocked)"
                  searchPlaceholder="Search country or code..."
                  emptyLabel="No matching country found."
                  unsetItem={{
                    value: UNSET_COUNTRY,
                    label: "Unconfirmed (Auto blocked)",
                    keywords: "unconfirmed unset none block",
                  }}
                  primaryGroupLabel="Popular & pack-ready"
                  primaryItems={pinnedCountryChoices}
                  secondaryGroupLabel="All countries (A–Z)"
                  secondaryItems={allCountryChoices}
                  className="h-10 text-xs"
                  onSelect={handleCountryChange}
                />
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
                <SearchableCatalogSelect
                  id="le-currency"
                  value={currencyCode}
                  placeholder="Select currency"
                  searchPlaceholder="Search currency code or name..."
                  emptyLabel="No matching currency found."
                  primaryGroupLabel="All currencies"
                  primaryItems={currencyChoices}
                  className="h-10 text-xs"
                  onSelect={setCurrencyCode}
                />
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

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingId) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete legal entity?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  This will permanently remove{" "}
                  <strong className="text-foreground">{deleteTarget?.legalName}</strong> (
                  <code className="font-mono text-xs">{deleteTarget?.code}</code>) from your
                  workspace.
                </p>
                {deleteTarget?.isDefault ? (
                  <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                    This is currently your default legal entity. Consider marking another entity as
                    default first if you run multi-entity payroll.
                  </p>
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(deletingId)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={Boolean(deletingId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {deletingId ? "Deleting..." : "Delete entity"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
