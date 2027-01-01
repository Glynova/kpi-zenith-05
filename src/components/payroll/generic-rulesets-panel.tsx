import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Copy,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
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
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  buildGenericSimulationPreview,
  formatEntityMinor,
  PAY_FREQUENCY_VALUES,
  parseGenericRulesetV1,
  type GenericComponentV1,
  type GenericRulesetV1,
  type PayFrequency,
  type StatutoryRulesetRecord,
} from "@/lib/payroll";
import {
  activateGenericRulesetFn,
  cloneGenericRulesetFn,
  createGenericRulesetDraftFn,
  deleteGenericRulesetDraftFn,
  listGenericRulesetsFn,
  retireOrCloseGenericRulesetFn,
  updateGenericRulesetDraftFn,
} from "@/lib/payroll-generic-rulesets.functions";

const ACCOUNTANT_NOTICE =
  "Customer-defined rules; verify with your accountant. These are not an official statutory table.";

function makeDefaultDraftData(currencyCode: string): GenericRulesetV1 {
  return {
    schemaVersion: 1,
    currencyCode: currencyCode || "USD",
    notes: "",
    components: [
      {
        code: "INCOME_TAX",
        label: "Income Tax",
        side: "tax",
        basis: "taxable",
        method: "percent",
        jurisdiction: "work",
        rate: "0.10",
      },
    ],
  };
}

function makeBlankComponent(): GenericComponentV1 {
  return {
    code: "CUSTOM_DED",
    label: "Custom Deduction",
    side: "employee_deduction",
    basis: "gross",
    method: "percent",
    jurisdiction: "work",
    rate: "0.02",
  };
}

function toFriendlyDate(iso: string): string {
  return iso || "—";
}

export function GenericRulesetsPanel({
  businessId,
  legalEntityId,
  countryCode,
  currencyCode,
  locale,
  canEdit,
  isFocused,
}: {
  businessId: string | null;
  legalEntityId: string;
  countryCode: string;
  currencyCode: string;
  locale?: string | null;
  canEdit: boolean;
  isFocused?: boolean;
}) {
  const [rulesets, setRulesets] = useState<StatutoryRulesetRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Builder modal state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<StatutoryRulesetRecord | null>(null);
  const [version, setVersion] = useState("2025.1");
  const [effectiveFrom, setEffectiveFrom] = useState("2025-01-01");
  const [effectiveTo, setEffectiveTo] = useState("");
  const [notes, setNotes] = useState("");
  const [components, setComponents] = useState<GenericComponentV1[]>(
    makeDefaultDraftData(currencyCode).components,
  );
  const [savingDraft, setSavingDraft] = useState(false);

  // Simulator state
  const [simOpen, setSimOpen] = useState(false);
  const [simTarget, setSimTarget] = useState<StatutoryRulesetRecord | null>(null);
  const [simGross, setSimGross] = useState("5000");
  const [simBasic, setSimBasic] = useState("");
  const [simFreq, setSimFreq] = useState<PayFrequency>("monthly");

  // Activate confirmation modal
  const [activateTarget, setActivateTarget] = useState<StatutoryRulesetRecord | null>(null);

  // Close effective_to modal
  const [closeTarget, setCloseTarget] = useState<StatutoryRulesetRecord | null>(null);
  const [closeDate, setCloseDate] = useState("");

  // Clone modal
  const [cloneTarget, setCloneTarget] = useState<StatutoryRulesetRecord | null>(null);
  const [cloneVersion, setCloneVersion] = useState("");
  const [cloneFrom, setCloneFrom] = useState("");
  const [cloneTo, setCloneTo] = useState("");

  const reload = useCallback(async () => {
    if (!businessId || !hasConfiguredSupabaseEnv()) {
      setRulesets([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = (await listGenericRulesetsFn({
        data: { businessId, legalEntityId },
      })) as { rulesets: StatutoryRulesetRecord[] };
      setRulesets(res.rulesets);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load payroll rules.");
    } finally {
      setLoading(false);
    }
  }, [businessId, legalEntityId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const activeRulesets = useMemo(() => rulesets.filter((r) => r.status === "active"), [rulesets]);
  const draftRulesets = useMemo(() => rulesets.filter((r) => r.status === "draft"), [rulesets]);
  const retiredRulesets = useMemo(() => rulesets.filter((r) => r.status === "retired"), [rulesets]);

  const openCreateDraft = () => {
    const base = makeDefaultDraftData(currencyCode);
    setEditingDraft(null);
    setVersion(`${new Date().getFullYear()}.${draftRulesets.length + activeRulesets.length + 1}`);
    setEffectiveFrom(`${new Date().getFullYear()}-01-01`);
    setEffectiveTo("");
    setNotes("");
    setComponents(base.components);
    setBuilderOpen(true);
  };

  const openEditDraft = (record: StatutoryRulesetRecord) => {
    try {
      const parsed = parseGenericRulesetV1(record.data);
      setEditingDraft(record);
      setVersion(record.version);
      setEffectiveFrom(record.effectiveFrom);
      setEffectiveTo(record.effectiveTo ?? "");
      setNotes(parsed.notes ?? "");
      setComponents(parsed.components.map((c) => ({ ...c })));
      setBuilderOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Draft ruleset JSON is invalid.");
    }
  };

  const updateComponent = (idx: number, patch: Partial<GenericComponentV1>) => {
    setComponents((prev) =>
      prev.map((comp, i) => {
        if (i !== idx) return comp;
        const next: GenericComponentV1 = { ...comp, ...patch };
        if (patch.method === "flat") {
          next.amount = next.amount ?? "0";
          delete next.rate;
          delete next.brackets;
        } else if (patch.method === "percent") {
          next.rate = next.rate ?? "0.05";
          delete next.amount;
          delete next.brackets;
        } else if (patch.method === "progressive_brackets") {
          next.brackets = next.brackets ?? [{ upTo: null, rate: "0.10" }];
          delete next.amount;
          delete next.rate;
        }
        return next;
      }),
    );
  };

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId) return;

    const payload: GenericRulesetV1 = {
      schemaVersion: 1,
      currencyCode: currencyCode || "USD",
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      components: components.map((c) => {
        const clean: Record<string, unknown> = {
          code: c.code.trim().toUpperCase(),
          label: c.label.trim(),
          side: c.side,
          basis: c.basis,
          method: c.method,
          jurisdiction: c.jurisdiction ?? "work",
        };
        if (c.method === "flat") clean.amount = c.amount ?? "0";
        if (c.method === "percent") clean.rate = c.rate ?? "0";
        if (c.method === "progressive_brackets") clean.brackets = c.brackets ?? [];
        if (c.floor?.trim()) clean.floor = c.floor.trim();
        if (c.cap?.trim()) clean.cap = c.cap.trim();
        if (c.side === "employee_deduction" && c.reducesTaxableBase !== undefined) {
          clean.reducesTaxableBase = c.reducesTaxableBase;
        }
        if (c.side === "earning" && c.isTaxable !== undefined) {
          clean.isTaxable = c.isTaxable;
        }
        if (
          c.applies_if &&
          (c.applies_if.min_base ||
            c.applies_if.max_base ||
            (c.applies_if.pay_frequency && c.applies_if.pay_frequency.length > 0))
        ) {
          const cond: Record<string, unknown> = {};
          if (c.applies_if.min_base?.trim()) cond.min_base = c.applies_if.min_base.trim();
          if (c.applies_if.max_base?.trim()) cond.max_base = c.applies_if.max_base.trim();
          if (c.applies_if.pay_frequency && c.applies_if.pay_frequency.length > 0) {
            cond.pay_frequency = c.applies_if.pay_frequency;
          }
          clean.applies_if = cond;
        }
        return clean as GenericComponentV1;
      }),
    };

    try {
      parseGenericRulesetV1(payload);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Invalid rule configuration.");
      return;
    }

    setSavingDraft(true);
    try {
      if (editingDraft) {
        await updateGenericRulesetDraftFn({
          data: {
            businessId,
            legalEntityId,
            rulesetId: editingDraft.id,
            version: version.trim(),
            effectiveFrom,
            effectiveTo: effectiveTo || null,
            data: payload,
          },
        });
        toast.success(`Updated draft ruleset v${version.trim()}.`);
      } else {
        await createGenericRulesetDraftFn({
          data: {
            businessId,
            legalEntityId,
            version: version.trim(),
            effectiveFrom,
            effectiveTo: effectiveTo || null,
            data: payload,
          },
        });
        toast.success(`Created draft ruleset v${version.trim()}.`);
      }
      setBuilderOpen(false);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save draft ruleset.");
    } finally {
      setSavingDraft(false);
    }
  };

  const handleDeleteDraft = async (record: StatutoryRulesetRecord) => {
    if (!businessId) return;
    setBusyId(record.id);
    try {
      await deleteGenericRulesetDraftFn({
        data: { businessId, legalEntityId, rulesetId: record.id },
      });
      toast.success(`Deleted draft v${record.version}.`);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete draft.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmActivate = async () => {
    if (!businessId || !activateTarget) return;
    setBusyId(activateTarget.id);
    try {
      await activateGenericRulesetFn({
        data: { businessId, legalEntityId, rulesetId: activateTarget.id },
      });
      toast.success(`Activated ruleset v${activateTarget.version}.`);
      setActivateTarget(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not activate ruleset.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRetire = async (record: StatutoryRulesetRecord) => {
    if (!businessId) return;
    setBusyId(record.id);
    try {
      await retireOrCloseGenericRulesetFn({
        data: { businessId, legalEntityId, rulesetId: record.id, action: "retire" },
      });
      toast.success(`Retired ruleset v${record.version}.`);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not retire ruleset.");
    } finally {
      setBusyId(null);
    }
  };

  const handleCloseEffectiveTo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId || !closeTarget || !closeDate) return;
    setBusyId(closeTarget.id);
    try {
      await retireOrCloseGenericRulesetFn({
        data: {
          businessId,
          legalEntityId,
          rulesetId: closeTarget.id,
          action: "close_effective_to",
          effectiveTo: closeDate,
        },
      });
      toast.success(`Closed effective end date for v${closeTarget.version}.`);
      setCloseTarget(null);
      setCloseDate("");
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not close effective end date.");
    } finally {
      setBusyId(null);
    }
  };

  const handleClone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId || !cloneTarget) return;
    setBusyId(cloneTarget.id);
    try {
      await cloneGenericRulesetFn({
        data: {
          businessId,
          legalEntityId,
          sourceRulesetId: cloneTarget.id,
          newVersion: cloneVersion.trim(),
          effectiveFrom: cloneFrom,
          effectiveTo: cloneTo || null,
        },
      });
      toast.success(`Cloned as draft v${cloneVersion.trim()}.`);
      setCloneTarget(null);
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clone ruleset.");
    } finally {
      setBusyId(null);
    }
  };

  const runPreview = (record: StatutoryRulesetRecord | null) => {
    if (!record) return null;
    try {
      return buildGenericSimulationPreview({
        rulesetData: record.data,
        countryCode,
        sampleGrossPay: simGross || "0",
        sampleBasicPay: simBasic.trim() || null,
        payFrequency: simFreq,
      });
    } catch {
      return null;
    }
  };

  const simPreview = useMemo(
    () => runPreview(simTarget),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [simTarget, simGross, simBasic, simFreq, countryCode],
  );
  const activatePreview = useMemo(
    () => runPreview(activateTarget),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activateTarget, countryCode],
  );

  return (
    <div
      id={isFocused ? "payroll-rules" : undefined}
      className="space-y-3 rounded-lg border border-border bg-muted/20 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wide text-foreground">
              Payroll rules ({countryCode})
            </h3>
            <Badge
              variant="outline"
              className="border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300"
            >
              Custom fallback engine
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">{ACCOUNTANT_NOTICE}</p>
        </div>

        {canEdit ? (
          <Button type="button" size="sm" variant="outline" onClick={openCreateDraft}>
            <Plus className="mr-1.5 size-3.5" />
            Create draft
          </Button>
        ) : null}
      </div>

      {loadError ? <p className="text-xs text-destructive">{loadError}</p> : null}

      {loading ? (
        <p className="text-xs text-muted-foreground">Loading payroll rules...</p>
      ) : (
        <div className="space-y-2.5">
          {/* Active Rulesets */}
          {activeRulesets.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No active custom ruleset for this entity yet. Automatic statutory calculation stays
              blocked until a draft is activated.
            </p>
          ) : (
            activeRulesets.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-card px-3 py-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">v{r.version}</span>
                    <Badge className="border-0 bg-emerald-500/15 text-xs text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="mr-1 size-3" />
                      Active
                    </Badge>
                    <span className="text-muted-foreground tabular-nums">
                      {toFriendlyDate(r.effectiveFrom)} → {r.effectiveTo ?? "Open-ended"}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() => {
                      setSimTarget(r);
                      setSimOpen(true);
                    }}
                  >
                    <Play className="mr-1 size-3" />
                    Simulate
                  </Button>
                  {canEdit ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => {
                          setCloneTarget(r);
                          setCloneVersion(`${r.version}-copy`);
                          setCloneFrom(r.effectiveFrom);
                          setCloneTo("");
                        }}
                      >
                        <Copy className="mr-1 size-3" />
                        Clone
                      </Button>
                      {r.effectiveTo === null ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => {
                            setCloseTarget(r);
                            setCloseDate(r.effectiveFrom);
                          }}
                        >
                          Close end date
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                        disabled={busyId === r.id}
                        onClick={() => void handleRetire(r)}
                      >
                        <Archive className="mr-1 size-3" />
                        Retire
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>
            ))
          )}

          {/* Drafts (admin-only visibility enforced by server + RLS) */}
          {canEdit && draftRulesets.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-semibold text-muted-foreground">Drafts</p>
              {draftRulesets.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-card px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">v{r.version}</span>
                    <Badge variant="outline" className="text-xs">
                      Draft
                    </Badge>
                    <span className="text-muted-foreground tabular-nums">
                      {toFriendlyDate(r.effectiveFrom)} → {r.effectiveTo ?? "Open-ended"}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        setSimTarget(r);
                        setSimOpen(true);
                      }}
                    >
                      <Play className="mr-1 size-3" />
                      Simulate
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() => openEditDraft(r)}
                    >
                      <Pencil className="mr-1 size-3" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="default"
                      className="h-7 px-2 text-xs"
                      disabled={busyId === r.id}
                      onClick={() => setActivateTarget(r)}
                    >
                      Activate
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                      disabled={busyId === r.id}
                      onClick={() => void handleDeleteDraft(r)}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {/* Retired History */}
          {retiredRulesets.length > 0 ? (
            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-semibold text-muted-foreground">Retired history</p>
              {retiredRulesets.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 bg-card/60 px-3 py-1.5 text-xs text-muted-foreground"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">v{r.version}</span>
                    <Badge variant="secondary" className="text-xs">
                      Retired
                    </Badge>
                    <span className="tabular-nums">
                      {toFriendlyDate(r.effectiveFrom)} → {r.effectiveTo ?? "Open-ended"}
                    </span>
                  </div>
                  {canEdit ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() => {
                        setCloneTarget(r);
                        setCloneVersion(`${r.version}-new`);
                        setCloneFrom(new Date().toISOString().slice(0, 10));
                        setCloneTo("");
                      }}
                    >
                      <Copy className="mr-1 size-3" />
                      Clone
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}

      {/* Draft Builder Dialog */}
      <Dialog open={builderOpen} onOpenChange={setBuilderOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingDraft ? `Edit Draft v${editingDraft.version}` : "New Custom Ruleset Draft"}
            </DialogTitle>
            <DialogDescription>
              Declarative components only (no formula strings). {ACCOUNTANT_NOTICE}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveDraft} className="space-y-4">
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-200">
              Supported conditions: <code>min_base</code>, <code>max_base</code>, and{" "}
              <code>pay_frequency</code>. Employment-type conditions are not available yet.
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="gr-version" className="text-xs">
                  Version
                </Label>
                <Input
                  id="gr-version"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  maxLength={32}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="gr-from" className="text-xs">
                  Effective from
                </Label>
                <Input
                  id="gr-from"
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="gr-to" className="text-xs">
                  Effective to (optional)
                </Label>
                <Input
                  id="gr-to"
                  type="date"
                  value={effectiveTo}
                  onChange={(e) => setEffectiveTo(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">Rule components</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setComponents((prev) => [...prev, makeBlankComponent()])}
                >
                  <Plus className="mr-1 size-3.5" />
                  Add component
                </Button>
              </div>
              <div className="space-y-3">
                {components.map((comp, idx) => (
                  <div key={idx} className="space-y-2 rounded-lg border border-border p-3 text-xs">
                    <div className="grid gap-2 sm:grid-cols-3">
                      <Input
                        aria-label="Component code"
                        placeholder="CODE"
                        value={comp.code}
                        onChange={(e) =>
                          updateComponent(idx, { code: e.target.value.toUpperCase() })
                        }
                        required
                      />
                      <Input
                        aria-label="Component label"
                        placeholder="Label"
                        value={comp.label}
                        onChange={(e) => updateComponent(idx, { label: e.target.value })}
                        required
                      />
                      <Select
                        value={comp.side}
                        onValueChange={(v) =>
                          updateComponent(idx, {
                            side: v as GenericComponentV1["side"],
                            basis:
                              (v === "earning" || v === "employee_deduction") &&
                              comp.basis === "taxable"
                                ? "gross"
                                : comp.basis,
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="earning">Earning</SelectItem>
                          <SelectItem value="employee_deduction">Employee deduction</SelectItem>
                          <SelectItem value="employer_contribution">
                            Employer contribution
                          </SelectItem>
                          <SelectItem value="tax">Tax</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4">
                      <Select
                        value={comp.basis}
                        onValueChange={(v) =>
                          updateComponent(idx, { basis: v as GenericComponentV1["basis"] })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="gross">Basis: Gross</SelectItem>
                          <SelectItem value="basic">Basis: Basic</SelectItem>
                          {comp.side === "tax" || comp.side === "employer_contribution" ? (
                            <SelectItem value="taxable">Basis: Taxable</SelectItem>
                          ) : null}
                        </SelectContent>
                      </Select>

                      <Select
                        value={comp.method}
                        onValueChange={(v) =>
                          updateComponent(idx, { method: v as GenericComponentV1["method"] })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="flat">Flat amount</SelectItem>
                          <SelectItem value="percent">Percentage (0–1)</SelectItem>
                          <SelectItem value="progressive_brackets">Progressive brackets</SelectItem>
                        </SelectContent>
                      </Select>

                      {comp.method === "flat" ? (
                        <Input
                          aria-label="Flat amount"
                          placeholder="Amount (e.g. 50)"
                          value={comp.amount ?? ""}
                          onChange={(e) => updateComponent(idx, { amount: e.target.value })}
                          required
                        />
                      ) : comp.method === "percent" ? (
                        <Input
                          aria-label="Rate decimal"
                          placeholder="Rate (e.g. 0.05)"
                          value={comp.rate ?? ""}
                          onChange={(e) => updateComponent(idx, { rate: e.target.value })}
                          required
                        />
                      ) : (
                        <span className="self-center text-xs text-muted-foreground">
                          {comp.brackets?.length ?? 0} bracket(s)
                        </span>
                      )}

                      <div className="flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={components.length <= 1}
                          onClick={() => setComponents((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-destructive hover:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-4">
                      <Input
                        placeholder="Floor (optional)"
                        value={comp.floor ?? ""}
                        onChange={(e) =>
                          updateComponent(idx, { floor: e.target.value || undefined })
                        }
                      />
                      <Input
                        placeholder="Cap (optional)"
                        value={comp.cap ?? ""}
                        onChange={(e) => updateComponent(idx, { cap: e.target.value || undefined })}
                      />
                      <Input
                        placeholder="min_base (optional)"
                        value={comp.applies_if?.min_base ?? ""}
                        onChange={(e) =>
                          updateComponent(idx, {
                            applies_if: {
                              ...comp.applies_if,
                              min_base: e.target.value || undefined,
                            },
                          })
                        }
                      />
                      <Input
                        placeholder="max_base (optional)"
                        value={comp.applies_if?.max_base ?? ""}
                        onChange={(e) =>
                          updateComponent(idx, {
                            applies_if: {
                              ...comp.applies_if,
                              max_base: e.target.value || undefined,
                            },
                          })
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <Label htmlFor="gr-notes" className="text-xs">
                Notes (optional)
              </Label>
              <Input
                id="gr-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={1000}
                placeholder="Internal reference or accountant sign-off note"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setBuilderOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingDraft}>
                {savingDraft ? "Saving..." : "Save draft"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Simulator Dialog */}
      <Dialog open={simOpen} onOpenChange={setSimOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Simulator — v{simTarget?.version}</DialogTitle>
            <DialogDescription>
              Read-only preview using exact decimal HALF_UP rounding. {ACCOUNTANT_NOTICE}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <p className="text-xs text-muted-foreground">
              Supported conditions: <code>min_base</code>, <code>max_base</code>,{" "}
              <code>pay_frequency</code>. Employment-type conditions are not available yet.
            </p>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="space-y-1">
                <Label className="text-xs">Gross pay ({currencyCode})</Label>
                <Input value={simGross} onChange={(e) => setSimGross(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Basic pay (optional)</Label>
                <Input
                  value={simBasic}
                  onChange={(e) => setSimBasic(e.target.value)}
                  placeholder="Defaults to gross"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Pay frequency</Label>
                <Select value={simFreq} onValueChange={(v) => setSimFreq(v as PayFrequency)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAY_FREQUENCY_VALUES.map((freq) => (
                      <SelectItem key={freq} value={freq}>
                        {freq}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {simPreview ? (
              <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                {simPreview.lines.length === 0 ? (
                  <p className="text-muted-foreground">No components matched for this input.</p>
                ) : (
                  simPreview.lines.map((line) => (
                    <div key={line.componentCode} className="flex justify-between tabular-nums">
                      <span>
                        {line.label} <span className="text-muted-foreground">({line.side})</span>
                      </span>
                      <span className="font-medium">
                        {formatEntityMinor(
                          line.amountMinor,
                          line.currencyCode,
                          currencyCode,
                          locale,
                        )}
                      </span>
                    </div>
                  ))
                )}
                <div className="border-t border-border pt-2 flex justify-between font-semibold tabular-nums">
                  <span>Total employee deductions</span>
                  <span>
                    {formatEntityMinor(
                      simPreview.totalEmployeeStatutoryMinor,
                      simPreview.currencyCode,
                      currencyCode,
                      locale,
                    )}
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-destructive">Invalid sample input or ruleset payload.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Activate Confirmation Dialog */}
      <Dialog open={Boolean(activateTarget)} onOpenChange={(o) => !o && setActivateTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Activate Ruleset v{activateTarget?.version}?</DialogTitle>
            <DialogDescription>
              Effective {activateTarget?.effectiveFrom} →{" "}
              {activateTarget?.effectiveTo ?? "Open-ended"}. Once active, the definition becomes
              immutable.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-900 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>{ACCOUNTANT_NOTICE}</p>
            </div>
            {activatePreview ? (
              <div className="rounded-md border border-border bg-muted/20 p-2.5 tabular-nums">
                <p className="mb-1 font-semibold">Sample output at {currencyCode} 5,000 gross</p>
                <p>
                  Employee total:{" "}
                  <strong>
                    {formatEntityMinor(
                      activatePreview.totalEmployeeStatutoryMinor,
                      activatePreview.currencyCode,
                      currencyCode,
                      locale,
                    )}
                  </strong>
                </p>
                <p>
                  Employer total:{" "}
                  <strong>
                    {formatEntityMinor(
                      activatePreview.totalEmployerStatutoryMinor,
                      activatePreview.currencyCode,
                      currencyCode,
                      locale,
                    )}
                  </strong>
                </p>
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setActivateTarget(null)}>
                Cancel
              </Button>
              <Button
                disabled={busyId === activateTarget?.id}
                onClick={() => void handleConfirmActivate()}
              >
                {busyId === activateTarget?.id ? "Activating..." : "Confirm & Activate"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Close Effective End Date Dialog */}
      <Dialog open={Boolean(closeTarget)} onOpenChange={(o) => !o && setCloseTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Close effective end date</DialogTitle>
            <DialogDescription>
              Set the inclusive end date for active ruleset v{closeTarget?.version}. Finalized
              payslip periods cannot be shortened.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCloseEffectiveTo} className="space-y-3">
            <Input
              type="date"
              value={closeDate}
              min={closeTarget?.effectiveFrom}
              onChange={(e) => setCloseDate(e.target.value)}
              required
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCloseTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busyId === closeTarget?.id}>
                Save end date
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Clone Dialog */}
      <Dialog open={Boolean(cloneTarget)} onOpenChange={(o) => !o && setCloneTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Clone v{cloneTarget?.version} as draft</DialogTitle>
            <DialogDescription>Creates a new editable draft version.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleClone} className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs">New version</Label>
              <Input
                value={cloneVersion}
                onChange={(e) => setCloneVersion(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Effective from</Label>
              <Input
                type="date"
                value={cloneFrom}
                onChange={(e) => setCloneFrom(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Effective to (optional)</Label>
              <Input type="date" value={cloneTo} onChange={(e) => setCloneTo(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setCloneTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busyId === cloneTarget?.id}>
                Create clone
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
