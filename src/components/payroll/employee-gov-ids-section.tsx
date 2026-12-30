import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Lock, Save, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  getEmployeeGovIdEncryptionStatus,
  listMaskedEmployeeGovIds,
  revealEmployeeGovId,
  saveEmployeeGovId,
} from "@/lib/payroll-gov-ids.functions";
import type { PayrollEmployeeFieldDescriptor } from "@/lib/payroll";

const DEFAULT_REVEAL_MASK_MS = 30_000;
const ENCRYPTION_CONFIG_ERROR_RE =
  /Database encryption setup is pending|No server encryption secret|PAYROLL_ID_ACTIVE_KEY_ID|PAYROLL_ID_ENCRYPTION_KEYS|Encryption key .* (?:empty|must decode)|Active encryption key|Decryption key .* not found/i;

function isEncryptionConfigError(message: string): boolean {
  return ENCRYPTION_CONFIG_ERROR_RE.test(message);
}

export function EmployeeGovIdsSection({
  businessId,
  employeeId,
  countryCode,
  fields,
  canAccessGovIds,
}: {
  businessId: string | null;
  employeeId: string;
  countryCode: string | null;
  fields: readonly PayrollEmployeeFieldDescriptor[];
  canAccessGovIds: boolean;
}) {
  const [maskedByType, setMaskedByType] = useState<Record<string, string>>({});
  const [revealedByType, setRevealedByType] = useState<Record<string, string>>({});
  const [draftByType, setDraftByType] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyType, setBusyType] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [encryptionStatus, setEncryptionStatus] = useState<{
    configured: boolean;
    message: string | null;
  }>({ configured: true, message: null });

  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearTimer = (idType: string) => {
    const existing = timersRef.current.get(idType);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(idType);
    }
  };

  // Clear all revealed plaintext values immediately on unmount or employee change.
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      setRevealedByType({});
    };
  }, [employeeId]);

  const fetchMasked = useCallback(async () => {
    if (!businessId || !countryCode || !canAccessGovIds || !hasConfiguredSupabaseEnv()) {
      setMaskedByType({});
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [list, status] = await Promise.all([
        listMaskedEmployeeGovIds({
          data: { businessId, employeeId },
        }),
        getEmployeeGovIdEncryptionStatus({
          data: { businessId },
        }),
      ]);
      const map: Record<string, string> = {};
      for (const item of list) {
        if (item.countryCode.toUpperCase() === countryCode.toUpperCase()) {
          map[item.idType.toUpperCase()] = item.maskedLast4;
        }
      }
      setMaskedByType(map);
      setEncryptionStatus(status);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load masked government IDs.");
    } finally {
      setLoading(false);
    }
  }, [businessId, employeeId, countryCode, canAccessGovIds]);

  useEffect(() => {
    void fetchMasked();
  }, [fetchMasked]);

  const handleToggleReveal = async (field: PayrollEmployeeFieldDescriptor) => {
    if (!businessId || !countryCode) return;
    const key = field.idType.toUpperCase();

    if (revealedByType[key]) {
      clearTimer(key);
      setRevealedByType((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }

    setBusyType(key);
    try {
      const res = await revealEmployeeGovId({
        data: {
          businessId,
          employeeId,
          countryCode,
          idType: key,
        },
      });
      setRevealedByType((prev) => ({ ...prev, [key]: res.plaintext }));
      clearTimer(key);
      const maskAfter = res.autoMaskAfterMs || DEFAULT_REVEAL_MASK_MS;
      timersRef.current.set(
        key,
        setTimeout(() => {
          setRevealedByType((prev) => {
            const next = { ...prev };
            delete next[key];
            return next;
          });
          timersRef.current.delete(key);
        }, maskAfter),
      );
      toast.info(
        `${field.label} revealed (audit-logged). Auto-masks in ${Math.round(maskAfter / 1000)}s.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Could not reveal ${field.label}.`;
      if (isEncryptionConfigError(msg)) {
        setEncryptionStatus({ configured: false, message: msg });
        toast.error(
          /migration|pending/i.test(msg)
            ? "Database encryption setup is pending. Apply the latest database migration to enable saving and revealing IDs."
            : "Government ID encryption is temporarily unavailable.",
        );
      } else {
        toast.error(msg);
      }
    } finally {
      setBusyType(null);
    }
  };

  const handleSaveField = async (field: PayrollEmployeeFieldDescriptor) => {
    if (!businessId || !countryCode) return;
    const key = field.idType.toUpperCase();
    const rawValue = (draftByType[key] ?? "").trim();
    if (!rawValue) {
      toast.error(`Enter a ${field.label} value to save.`);
      return;
    }
    if (field.pattern) {
      const regex = new RegExp(field.pattern);
      if (!regex.test(rawValue)) {
        toast.error(field.validationMessage || `Invalid ${field.label} format.`);
        return;
      }
    }

    setBusyType(key);
    try {
      const saved = await saveEmployeeGovId({
        data: {
          businessId,
          employeeId,
          countryCode,
          idType: key,
          value: rawValue,
          ...(field.pattern ? { pattern: field.pattern } : {}),
        },
      });
      setMaskedByType((prev) => ({ ...prev, [key]: saved.maskedLast4 }));
      setDraftByType((prev) => ({ ...prev, [key]: "" }));
      clearTimer(key);
      setRevealedByType((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      toast.success(`Saved encrypted ${field.label}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Could not save ${field.label}.`;
      if (isEncryptionConfigError(msg)) {
        setEncryptionStatus({ configured: false, message: msg });
        toast.error(
          /migration|pending/i.test(msg)
            ? "Database encryption setup is pending. Apply the latest database migration to enable saving and revealing IDs."
            : "Government ID encryption is temporarily unavailable.",
        );
      } else {
        toast.error(msg);
      }
    } finally {
      setBusyType(null);
    }
  };

  if (!countryCode || fields.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/20 px-3.5 py-3 text-xs text-muted-foreground">
        Confirm the employee&apos;s legal entity payroll country in Settings → Legal entities to
        configure country-specific government IDs.
      </div>
    );
  }

  if (!canAccessGovIds) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/20 px-3.5 py-3 text-xs text-muted-foreground">
        <Lock className="size-3.5 shrink-0" />
        Government IDs are restricted to Owner, Admin, and HR roles.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
          <Lock className="size-3.5 text-primary" />
          Government IDs ({countryCode})
        </p>
        <span className="text-xs text-muted-foreground">Encrypted · Reveal audited</span>
      </div>

      {!encryptionStatus.configured ? (
        <div
          role="status"
          aria-label="Government ID encryption unavailable"
          className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <p className="flex items-start gap-1.5 font-semibold">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              {/migration|pending/i.test(encryptionStatus.message ?? "")
                ? "Database encryption setup is pending"
                : "Government ID encryption is temporarily unavailable"}
            </span>
          </p>
          <p className="pl-5 text-amber-800/90 dark:text-amber-200/90">
            {/migration|pending/i.test(encryptionStatus.message ?? "")
              ? "Apply the latest database migration to enable automatic staff government ID encryption without server secrets."
              : "Saving and revealing IDs stay paused to protect staff records until encryption is ready."}
          </p>
        </div>
      ) : null}

      {loadError ? (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <ShieldAlert className="size-3.5 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : null}

      <div className="space-y-3">
        {fields.map((field) => {
          const key = field.idType.toUpperCase();
          const masked = maskedByType[key];
          const revealed = revealedByType[key];
          const draft = draftByType[key] ?? "";
          const isBusy = busyType === key;

          return (
            <div key={key} className="space-y-1.5 rounded-lg border border-border/80 bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor={`gov-${key}`} className="text-xs font-semibold text-foreground">
                  {field.label}
                </Label>
                {masked ? (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-foreground">{revealed ?? masked}</span>
                    <button
                      type="button"
                      disabled={isBusy || (!revealed && !encryptionStatus.configured)}
                      onClick={() => void handleToggleReveal(field)}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {revealed ? (
                        <>
                          <EyeOff className="size-3" />
                          Hide
                        </>
                      ) : (
                        <>
                          <Eye className="size-3" />
                          Reveal
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">
                    {loading ? "Loading..." : "Not stored"}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Input
                  id={`gov-${key}`}
                  type="text"
                  autoComplete="off"
                  disabled={!encryptionStatus.configured}
                  value={draft}
                  onChange={(e) => setDraftByType((prev) => ({ ...prev, [key]: e.target.value }))}
                  placeholder={
                    !encryptionStatus.configured
                      ? "Temporarily unavailable"
                      : masked
                        ? "Enter new value to replace"
                        : field.placeholder
                  }
                  className="h-9 text-xs font-mono"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 shrink-0 text-xs"
                  disabled={isBusy || !encryptionStatus.configured || !draft.trim()}
                  onClick={() => void handleSaveField(field)}
                >
                  <Save className="mr-1 size-3" />
                  Save
                </Button>
              </div>
              {field.helpText ? (
                <p className="text-xs text-muted-foreground">{field.helpText}</p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
