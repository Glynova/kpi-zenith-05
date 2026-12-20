import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileUp, Paperclip, Plus, Scale, X } from "lucide-react";
import { toast } from "sonner";

import { InlineStatus, LedgerSurface } from "@/components/financial-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import { Button } from "@/components/ui/button";
import { mergeShopPaymentMethods, normalizePaymentMethodName } from "@/lib/invoices";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import {
  postPhWithholdingJournalEntry,
  saveCwtCollectionRecord,
  uploadForm2307File,
} from "@/lib/tax/service";
import type { WithholdingCategory } from "@/lib/tax/types";
import {
  buildArCwtJournalLines,
  calculatePhWithholdingBreakdown,
  round2,
} from "@/lib/tax/withholding";
import { cn } from "@/lib/utils";

export function PhCwtCollectionModal({
  open,
  onClose,
  sourceType,
  invoiceId,
  arId,
  customerId,
  customerName,
  customerTin,
  documentNumber,
  grossAmountDue,
  defaultAtcCode,
  defaultSubjectToCwt = false,
  isPhilippines,
  isCompanyVatRegistered,
  atcs,
  businessId,
  actorEmail,
  currencyLabel,
  formatMoney,
  paymentMethods,
  onAddPaymentMethod,
  onComplete,
}: {
  open: boolean;
  onClose: () => void;
  sourceType: "invoice" | "ar_collection";
  invoiceId?: string | null;
  arId?: string | null;
  customerId?: string | null;
  customerName: string;
  customerTin?: string | null;
  documentNumber?: string | null;
  grossAmountDue: number;
  defaultAtcCode?: string | null;
  defaultSubjectToCwt?: boolean;
  isPhilippines: boolean;
  isCompanyVatRegistered: boolean;
  atcs: WithholdingCategory[];
  businessId: string;
  actorEmail?: string | null;
  currencyLabel: string;
  formatMoney: (value: number) => string;
  paymentMethods?: string[];
  onAddPaymentMethod?: (methodName: string) => Promise<string[]>;
  onComplete: (result: {
    grossSettled: number;
    cashCollected: number;
    cwtAmount: number;
    method: string;
    journalEntryId: string | null;
  }) => Promise<void>;
}) {
  const queryClient = useQueryClient();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const activeAtcs = useMemo(
    () => atcs.filter((a) => a.isActive !== false && !a.isArchived),
    [atcs],
  );
  const availableMethods = useMemo(() => mergeShopPaymentMethods(paymentMethods), [paymentMethods]);

  const [grossInput, setGrossInput] = useState(() => String(round2(grossAmountDue)));
  const [collectionDate, setCollectionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [method, setMethod] = useState<string>(() =>
    availableMethods.includes("Bank") ? "Bank" : (availableMethods[0] ?? "Cash"),
  );
  const [addingMethod, setAddingMethod] = useState(false);
  const [newMethodName, setNewMethodName] = useState("");
  const [savingMethod, setSavingMethod] = useState(false);
  const [clientWithheldTax, setClientWithheldTax] = useState(isPhilippines && defaultSubjectToCwt);
  const [atcCode, setAtcCode] = useState(
    defaultAtcCode ||
      activeAtcs.find((a) => a.atcCode === "WC160")?.atcCode ||
      activeAtcs[0]?.atcCode ||
      "WC160",
  );
  const [manualCwtInput, setManualCwtInput] = useState<string>("");
  const [form2307Ref, setForm2307Ref] = useState("");
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setGrossInput(String(round2(grossAmountDue)));
    setClientWithheldTax(isPhilippines && defaultSubjectToCwt);
    setAtcCode(
      defaultAtcCode ||
        activeAtcs.find((a) => a.atcCode === "WC160")?.atcCode ||
        activeAtcs[0]?.atcCode ||
        "WC160",
    );
    setManualCwtInput("");
    setForm2307Ref("");
    setUploadedFile(null);
    setAddingMethod(false);
    setNewMethodName("");
  }, [open, grossAmountDue, isPhilippines, defaultSubjectToCwt, defaultAtcCode, activeAtcs]);

  const grossSettled = Math.max(0, round2(Number(grossInput) || 0));
  const selectedAtc = activeAtcs.find((a) => a.atcCode === atcCode) ?? activeAtcs[0] ?? null;

  const autoBreakdown = useMemo(
    () =>
      calculatePhWithholdingBreakdown({
        grossAmount: grossSettled,
        isVatRegistered: isCompanyVatRegistered,
        subjectToWithholding: isPhilippines && clientWithheldTax && Boolean(selectedAtc),
        atcCode: selectedAtc?.atcCode ?? null,
        atcName: selectedAtc?.name ?? null,
        atcRate: selectedAtc?.rate ?? 0,
      }),
    [grossSettled, isCompanyVatRegistered, isPhilippines, clientWithheldTax, selectedAtc],
  );

  const effectiveCwt = useMemo(() => {
    if (!isPhilippines || !clientWithheldTax) return 0;
    if (manualCwtInput.trim() !== "") {
      const parsed = Number(manualCwtInput);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.min(grossSettled, round2(parsed));
      }
    }
    return autoBreakdown.withholdingAmount;
  }, [
    isPhilippines,
    clientWithheldTax,
    manualCwtInput,
    grossSettled,
    autoBreakdown.withholdingAmount,
  ]);

  const cashCollected = round2(Math.max(0, grossSettled - effectiveCwt));
  const has2307Evidence = Boolean(form2307Ref.trim() || uploadedFile);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    if (grossSettled <= 0) {
      toast.error("Please enter a valid collection amount.");
      return;
    }

    setSaving(true);
    try {
      let attachmentPath: string | null = null;
      if (isPhilippines && clientWithheldTax && uploadedFile) {
        attachmentPath = await uploadForm2307File(
          businessId,
          uploadedFile,
          form2307Ref.trim() || documentNumber || "2307",
        );
      }

      let journalEntryId: string | null = null;
      if (isPhilippines && clientWithheldTax && effectiveCwt > 0) {
        const glLines = buildArCwtJournalLines({
          grossSettled,
          cashCollected,
          cwtAmount: effectiveCwt,
          atcCode: selectedAtc?.atcCode ?? atcCode,
          customerId: customerId ?? null,
          customerName,
        });
        journalEntryId = await postPhWithholdingJournalEntry({
          businessId,
          entryNumberPrefix: "JE-CR",
          actorEmail,
          auditReason: `Recorded CWT collection (${selectedAtc?.atcCode ?? atcCode}) from ${customerName}`,
          draft: {
            journalType: "cash_receipts",
            entryDate: collectionDate,
            sourceDocumentType: sourceType === "invoice" ? "invoice_collection" : "ar_collection",
            sourceDocumentId: invoiceId || arId || customerId || `ar-${Date.now()}`,
            reference: documentNumber || `OR-${Date.now().toString().slice(-5)}`,
            memo: `Collection from ${customerName} · Less CWT ${selectedAtc?.atcCode ?? atcCode} (${formatMoney(effectiveCwt)})`,
            lines: glLines,
          },
        });

        await saveCwtCollectionRecord(
          {
            businessId,
            sourceType: sourceType === "invoice" ? "invoice" : "ar_balance",
            invoiceId: invoiceId ?? null,
            arId: arId ?? null,
            customerId: customerId ?? null,
            customerName,
            customerTin: customerTin ?? null,
            documentNumber: documentNumber ?? null,
            collectionDate,
            paymentMethod: method.toLowerCase(),
            grossSettled,
            cashCollected,
            taxBaseAmount: autoBreakdown.taxBase,
            cwtAtcCode: selectedAtc?.atcCode ?? atcCode,
            cwtRate: selectedAtc?.rate ?? 0,
            cwtAmount: effectiveCwt,
            form2307Ref: form2307Ref.trim() || null,
            attachmentPath,
            certificateStatus: has2307Evidence ? "collected" : "pending_2307",
            journalEntryId,
            notes: null,
          },
          actorEmail,
        );
      }

      await onComplete({
        grossSettled,
        cashCollected,
        cwtAmount: effectiveCwt,
        method,
        journalEntryId,
      });

      void queryClient.invalidateQueries({ queryKey: ["tax-workspace"] });
      toast.success(
        isPhilippines && clientWithheldTax && effectiveCwt > 0
          ? `Recorded collection · Cash ${formatMoney(cashCollected)} + CWT ${formatMoney(effectiveCwt)} (${has2307Evidence ? "2307 Collected" : "Pending 2307"})`
          : `Recorded ${formatMoney(grossSettled)} collection from ${customerName}`,
      );
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record collection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:rounded-[14px] sm:border sm:p-5">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/25 sm:hidden"
        />
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-balance font-display text-lg font-semibold text-foreground">
              Record payment collection
            </h2>
            <span className="block text-xs text-muted-foreground">
              {customerName}
              {documentNumber ? ` · ${documentNumber}` : ""} · Gross due{" "}
              <span className="tabular-nums">{formatMoney(grossAmountDue)}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-foreground hover:bg-muted sm:size-9 sm:rounded-lg"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <ReadOnlyUpgradeNotice actionLabel="record payment collections" />
          <LedgerSurface className="space-y-3.5 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted-foreground">
                  Gross Settled ({currencyLabel})
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={grossInput}
                  onChange={(e) => setGrossInput(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-display text-base font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground">Collection Date</label>
                <input
                  type="date"
                  value={collectionDate}
                  onChange={(e) => setCollectionDate(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-border bg-input-bg px-3 text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-muted-foreground">Payment Method</label>
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => setAddingMethod((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
                  >
                    <Plus className="size-3" />
                    {addingMethod ? "Cancel" : "Add method"}
                  </button>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {availableMethods.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMethod(m)}
                    className={cn(
                      "min-h-11 rounded-lg border px-3 text-xs font-semibold transition-colors sm:min-h-8",
                      method.toLowerCase() === m.toLowerCase()
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {addingMethod && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    value={newMethodName}
                    onChange={(e) => setNewMethodName(e.target.value)}
                    placeholder="e.g. Maya, Check, BDO Transfer"
                    className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-input-bg px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-9 sm:text-xs"
                  />
                  <button
                    type="button"
                    disabled={savingMethod}
                    onClick={async () => {
                      const clean = normalizePaymentMethodName(newMethodName);
                      if (!clean) {
                        toast.error("Enter a payment method name.");
                        return;
                      }
                      setSavingMethod(true);
                      try {
                        if (onAddPaymentMethod) {
                          await onAddPaymentMethod(clean);
                        }
                        setMethod(clean);
                        setNewMethodName("");
                        setAddingMethod(false);
                        toast.success(`Saved payment method "${clean}"`);
                      } catch (err) {
                        toast.error(
                          err instanceof Error ? err.message : "Could not save payment method.",
                        );
                      } finally {
                        setSavingMethod(false);
                      }
                    }}
                    className="h-11 shrink-0 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 sm:h-9 sm:px-3"
                  >
                    {savingMethod ? "Saving..." : "Save"}
                  </button>
                </div>
              )}
            </div>

            {isPhilippines && (
              <div className="space-y-3 border-t border-border pt-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Scale className="size-4 text-muted-foreground" />
                    <div>
                      <span className="block text-xs font-semibold text-foreground">
                        Client Withheld Tax (CWT / Form 2307)
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        Net-of-VAT Tax Base (
                        {isCompanyVatRegistered ? "12% VAT Seller" : "Non-VAT Seller"})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={clientWithheldTax}
                    onClick={() => setClientWithheldTax(!clientWithheldTax)}
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 items-center rounded-md border border-border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                      clientWithheldTax ? "border-primary bg-primary" : "bg-muted",
                    )}
                  >
                    <span
                      className={cn(
                        "inline-block size-4 rounded-sm bg-white transition-transform",
                        clientWithheldTax ? "translate-x-5.5" : "translate-x-1",
                      )}
                    />
                  </button>
                </div>

                {clientWithheldTax && (
                  <div className="space-y-3 border-t border-border pt-3">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground">
                          Client CWT ATC
                        </label>
                        <select
                          value={atcCode}
                          onChange={(e) => {
                            setAtcCode(e.target.value);
                            setManualCwtInput("");
                          }}
                          className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        >
                          {activeAtcs.map((a) => (
                            <option key={a.atcCode} value={a.atcCode}>
                              {a.atcCode} ({a.rate}%) — {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground">
                          CWT Amount (Auto: {formatMoney(autoBreakdown.withholdingAmount)})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={manualCwtInput}
                          onChange={(e) => setManualCwtInput(e.target.value)}
                          placeholder={String(autoBreakdown.withholdingAmount)}
                          className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground">
                          BIR Form 2307 Ref No. (optional)
                        </label>
                        <input
                          value={form2307Ref}
                          onChange={(e) => setForm2307Ref(e.target.value)}
                          placeholder="Leave blank if Pending 2307"
                          className="mt-1 h-9 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-muted-foreground">
                          Upload Scanned Form 2307
                        </label>
                        <label className="mt-1 flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted/50">
                          {uploadedFile ? (
                            <>
                              <Paperclip className="size-3.5 shrink-0 text-primary" />
                              <span className="truncate">{uploadedFile.name}</span>
                            </>
                          ) : (
                            <>
                              <FileUp className="size-3.5 shrink-0 text-muted-foreground" />
                              <span className="truncate text-muted-foreground">
                                PDF, PNG, or JPG
                              </span>
                            </>
                          )}
                          <input
                            type="file"
                            accept="application/pdf,image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0] ?? null;
                              setUploadedFile(file);
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    <div className="space-y-1.5 border-t border-border pt-2.5 text-xs">
                      <div className="flex justify-between text-muted-foreground">
                        <span>Net-of-VAT Tax Base</span>
                        <span className="font-mono tabular-nums text-foreground">
                          {formatMoney(autoBreakdown.taxBase)}
                        </span>
                      </div>
                      <div className="flex justify-between font-semibold text-amber-700 dark:text-amber-400">
                        <span>Debit: Creditable Withholding Tax (1350 Asset)</span>
                        <span className="font-mono tabular-nums">{formatMoney(effectiveCwt)}</span>
                      </div>
                      <div className="flex justify-between font-display text-sm font-semibold text-foreground">
                        <span>Debit: Net Cash Collected</span>
                        <span className="font-mono tabular-nums text-primary">
                          {formatMoney(cashCollected)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-muted-foreground">
                          2307 Certificate Status
                        </span>
                        <InlineStatus tone={has2307Evidence ? "nominal" : "warning"}>
                          {has2307Evidence ? "2307 Collected" : "Pending 2307"}
                        </InlineStatus>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </LedgerSurface>

          <Button
            type="submit"
            disabled={isReadOnly || saving}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            className="h-10 w-full rounded-lg text-sm font-semibold"
          >
            {saving
              ? "Posting collection..."
              : isPhilippines && clientWithheldTax
                ? `Confirm cash ${formatMoney(cashCollected)} + CWT`
                : `Confirm ${formatMoney(grossSettled)} paid`}
          </Button>
        </form>
      </div>
    </div>
  );
}
