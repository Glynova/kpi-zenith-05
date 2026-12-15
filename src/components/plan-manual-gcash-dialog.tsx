import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, Loader2, QrCode, UploadCloud } from "lucide-react";
import { toast } from "sonner";

import { ImageUpload } from "@/components/image-upload";
import { OfficialPaymentLogo } from "@/components/payment-logos";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { submitManualGcashPayment } from "@/lib/billing.functions";
import { formatPHP } from "@/lib/billing";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  isValidGcashReference,
  MANUAL_GCASH_ACCOUNT_LABEL,
  MANUAL_GCASH_MOBILE_MASK,
  MANUAL_GCASH_PRICE_PHP,
  MANUAL_GCASH_QR_IMAGE_PATH,
  MANUAL_GCASH_USER_ID_MASK,
  normalizeGcashReference,
  submitPreviewManualPayment,
  type ManualPaymentRequestRecord,
} from "@/lib/manual-payments";
import { extractErrorMessage } from "@/lib/setup-helpers";

type Props = {
  businessId: string;
  businessName: string;
  country: string | null | undefined;
  submittedByUserId: string | null;
  submitterName: string | null;
  submitterEmail: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitted: (record: ManualPaymentRequestRecord) => void;
};

export function PlanManualGcashDialog({
  businessId,
  businessName,
  country,
  submittedByUserId,
  submitterName,
  submitterEmail,
  open,
  onOpenChange,
  onSubmitted,
}: Props) {
  const [referenceNumber, setReferenceNumber] = useState("");
  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const [qrImgFailed, setQrImgFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedRecord, setSubmittedRecord] = useState<ManualPaymentRequestRecord | null>(null);
  const previewInputRef = useRef<HTMLInputElement>(null);

  const cloudConfigured = hasConfiguredSupabaseEnv();

  useEffect(() => {
    if (!open) {
      setReferenceNumber("");
      setReceiptPath(null);
      setError(null);
      setSubmittedRecord(null);
      setSubmitting(false);
    }
  }, [open]);

  function handlePreviewReceiptPick(file?: File | null) {
    if (!file) return;
    const allowed = ["image/png", "image/jpeg", "image/jpg", "image/webp"];
    if (!allowed.includes(file.type.toLowerCase())) {
      toast.error("Please choose a PNG, JPG, or WEBP screenshot.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Preview receipt image must be under 2MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setReceiptPath(reader.result);
        setError(null);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const cleanRef = normalizeGcashReference(referenceNumber);
    if (!isValidGcashReference(cleanRef)) {
      setError("Enter a valid GCash reference number (6–40 letters or digits).");
      return;
    }
    if (!receiptPath) {
      setError("Upload your GCash payment receipt screenshot.");
      return;
    }

    setSubmitting(true);
    try {
      const record = cloudConfigured
        ? await submitManualGcashPayment({
            data: {
              businessId,
              referenceNumber: cleanRef,
              receiptPath,
            },
          })
        : submitPreviewManualPayment({
            businessId,
            businessName,
            country,
            submittedByUserId,
            submitterName,
            submitterEmail,
            referenceNumber: cleanRef,
            receiptPath,
          });

      setSubmittedRecord(record);
      toast.success("Manual GCash proof submitted for verification.");
      onSubmitted(record);
    } catch (err) {
      const message = extractErrorMessage(err, "Could not submit payment proof.");
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <OfficialPaymentLogo method="manual_gcash" size="sm" />
            <span>Early Adopter Promo · 1 Year Full Access</span>
          </DialogTitle>
        </DialogHeader>

        {submittedRecord ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="size-12 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-lg font-bold text-foreground">
              Payment proof submitted
            </h3>
            <div className="space-y-1 text-xs text-muted-foreground tabular-nums">
              <span className="block">
                Reference No.{" "}
                <strong className="font-mono font-semibold text-foreground">
                  {submittedRecord.referenceNumber}
                </strong>
              </span>
              <span className="block">
                Amount:{" "}
                <strong className="text-foreground">{formatPHP(MANUAL_GCASH_PRICE_PHP)}</strong> ·
                Philippines Early Adopter (1 Year All-Access)
              </span>
              <span className="block pt-1">
                Our team verifies manual GCash transfers and activates your 1-year subscription
                promptly.
              </span>
            </div>
            <Button type="button" className="mt-2" onClick={() => onOpenChange(false)}>
              Back to Billing
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="grid gap-5 pt-1 sm:grid-cols-[0.92fr_1.08fr]">
            {/* Left: Official GCash QR & Recipient Verification */}
            <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 p-4 text-center">
              <div className="w-full overflow-hidden rounded-lg border border-border bg-white">
                {!qrImgFailed ? (
                  <img
                    src={MANUAL_GCASH_QR_IMAGE_PATH}
                    alt="GCash InstaPay QR code for ₱1,000.00 Philippines Early Adopter Promo"
                    referrerPolicy="no-referrer"
                    onError={() => setQrImgFailed(true)}
                    className="mx-auto max-h-72 w-full object-contain"
                  />
                ) : (
                  <div className="flex h-60 flex-col items-center justify-center gap-2 bg-blue-50 px-4 text-center text-blue-900">
                    <QrCode className="size-10 text-[#007DFE]" />
                    <span className="text-sm font-bold">{MANUAL_GCASH_ACCOUNT_LABEL}</span>
                    <span className="text-xs">{MANUAL_GCASH_MOBILE_MASK}</span>
                    <span className="font-display text-lg font-extrabold tabular-nums">
                      {formatPHP(MANUAL_GCASH_PRICE_PHP)}
                    </span>
                  </div>
                )}
              </div>

              <div className="w-full space-y-1 text-xs tabular-nums">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Amount due</span>
                  <span className="font-display text-sm font-bold text-foreground">
                    {formatPHP(MANUAL_GCASH_PRICE_PHP)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Account</span>
                  <span className="font-semibold text-foreground">
                    {MANUAL_GCASH_ACCOUNT_LABEL}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Mobile</span>
                  <span className="font-mono text-[11px] text-foreground">
                    {MANUAL_GCASH_MOBILE_MASK}
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>User ID</span>
                  <span className="font-mono text-[11px] text-foreground">
                    {MANUAL_GCASH_USER_ID_MASK}
                  </span>
                </div>
              </div>

              <a
                href={MANUAL_GCASH_QR_IMAGE_PATH}
                download="Daraven-GCash-Early-Adopter-QR.jpg"
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted"
              >
                <Download className="size-3.5 shrink-0" />
                Save QR image
              </a>
            </div>

            {/* Right: Proof Submission Inputs */}
            <div className="flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
                  <span className="block font-semibold text-foreground">
                    How manual verification works
                  </span>
                  <ol className="list-inside list-decimal space-y-1 leading-relaxed">
                    <li>Send exactly ₱1,000.00 via GCash using the InstaPay QR code.</li>
                    <li>Enter your GCash reference number below.</li>
                    <li>Upload a clear screenshot of your GCash confirmation receipt.</li>
                  </ol>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-gcash-reference"
                    className="block text-xs font-semibold text-foreground"
                  >
                    GCash Reference Number
                  </label>
                  <input
                    id="manual-gcash-reference"
                    type="text"
                    required
                    value={referenceNumber}
                    onChange={(e) => {
                      setReferenceNumber(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="e.g. 9012345678901"
                    className="h-10 w-full rounded-lg border border-border bg-input-bg px-3 font-mono text-sm font-medium uppercase text-foreground placeholder:normal-case placeholder:font-sans placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-foreground">
                    Receipt Screenshot
                  </label>
                  {cloudConfigured ? (
                    <ImageUpload
                      variant="dropzone"
                      businessId={businessId}
                      pathPrefix="manual-billing"
                      value={receiptPath}
                      onChange={(next) => {
                        setReceiptPath(next);
                        if (error) setError(null);
                      }}
                      hint="Upload GCash receipt screenshot"
                      subHint="PNG, JPG, or WEBP showing ₱1,000.00 & Reference No."
                      disabled={submitting}
                    />
                  ) : (
                    <div>
                      <input
                        ref={previewInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        disabled={submitting}
                        onChange={(e) => handlePreviewReceiptPick(e.target.files?.[0])}
                      />
                      {receiptPath ? (
                        <div className="flex items-center gap-3 rounded-xl border border-border bg-card p-3">
                          <img
                            src={receiptPath}
                            alt="Receipt preview"
                            className="size-14 shrink-0 rounded-md border object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold text-foreground">
                              Receipt attached (local preview)
                            </span>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => previewInputRef.current?.click()}
                          >
                            Replace
                          </Button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => previewInputRef.current?.click()}
                          className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-6 text-center transition-colors hover:bg-muted/50"
                        >
                          <UploadCloud className="size-5 text-muted-foreground" />
                          <span className="text-xs font-semibold text-foreground">
                            Upload GCash receipt screenshot
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            PNG, JPG, WEBP up to 2MB
                          </span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive"
                  >
                    {error}
                  </div>
                )}
              </div>

              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submitting}
                  onClick={() => onOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={submitting || !receiptPath || !referenceNumber.trim()}
                >
                  {submitting && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                  {submitting ? "Submitting proof..." : "Submit for verification"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
