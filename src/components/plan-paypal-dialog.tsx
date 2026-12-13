import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, useEffect, useRef } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { OfficialPaymentLogo } from "@/components/payment-logos";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createPayPalOrder, capturePayPalOrder } from "@/lib/paypal.functions";
import { formatUSD, type AllAccessSlug } from "@/lib/billing";
import { toast } from "sonner";

type Props = {
  businessId: string;
  planSlug: AllAccessSlug;
  planName: string;
  termLabel?: string;
  usdTotal?: number;
  originalUsdTotal?: number;
  promoCode?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPaid?: () => void;
};

/**
 * Real PayPal Checkout dialog calling PayPal Orders v2,
 * redirecting to PayPal, and capturing the order server-side upon return.
 */
export function PlanPayPalDialog({
  businessId,
  planSlug,
  planName,
  termLabel,
  usdTotal = 20,
  originalUsdTotal,
  promoCode,
  open,
  onOpenChange,
  onPaid,
}: Props) {
  const navigate = useNavigate();
  const createOrderFn = useServerFn(createPayPalOrder);
  const captureOrderFn = useServerFn(capturePayPalOrder);

  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const capturedTokenRef = useRef<string | null>(null);
  const onPaidRef = useRef(onPaid);
  onPaidRef.current = onPaid;

  const displayUsd =
    typeof usdTotal === "number" && Number.isFinite(usdTotal) && usdTotal > 0 ? usdTotal : 20;
  const hasDiscount =
    typeof originalUsdTotal === "number" &&
    Number.isFinite(originalUsdTotal) &&
    originalUsdTotal > displayUsd;

  useEffect(() => {
    if (!open) {
      setError(null);
      setSuccess(false);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");
    const successParam = params.get("paypal_success");
    if (successParam === "true" && token && capturedTokenRef.current !== token) {
      capturedTokenRef.current = token;
      async function capture() {
        setLoading(true);
        setError(null);
        try {
          await captureOrderFn({
            data: {
              businessId,
              orderId: token!,
              planSlug,
              usdTotal: displayUsd,
            },
          });
          setSuccess(true);
          toast.success(`${planName} activated via PayPal!`);
          onPaidRef.current?.();
          window.history.replaceState({}, "", window.location.pathname);
        } catch (e) {
          capturedTokenRef.current = null;
          setError(e instanceof Error ? e.message : "Could not capture PayPal payment");
        } finally {
          setLoading(false);
        }
      }
      void capture();
    }
  }, [open, businessId, planSlug, planName, displayUsd, captureOrderFn]);

  async function handlePayPalCheckout() {
    setLoading(true);
    setError(null);
    try {
      const returnUrl = `${window.location.origin}/billing?paypal_success=true&plan=${planSlug}`;
      const cancelUrl = `${window.location.origin}/billing?paypal_cancel=true`;
      const trimmedPromo = promoCode?.trim();

      const res = await createOrderFn({
        data: {
          businessId,
          planSlug,
          planName,
          usdTotal: displayUsd,
          ...(trimmedPromo ? { promoCode: trimmedPromo } : {}),
          returnUrl,
          cancelUrl,
        },
      });

      if (res?.approvalUrl) {
        window.location.href = res.approvalUrl;
      } else {
        throw new Error("No approval URL received from PayPal.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not initialize PayPal checkout");
      setLoading(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <OfficialPaymentLogo method="paypal" size="sm" />
            <span>Pay {planName} with PayPal</span>
          </DialogTitle>
          <DialogDescription>
            {termLabel ? `${termLabel} term` : "All-Access"} ({formatUSD(displayUsd)} USD)
            {promoCode ? ` · Promo ${promoCode}` : ""}. Secure live checkout via PayPal.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-5 py-4">
          {error && (
            <span role="alert" className="text-center text-sm text-destructive">
              {error}
            </span>
          )}

          {!success ? (
            <div className="w-full space-y-4">
              <dl className="rounded-2xl border border-border bg-muted/30 p-4 text-center">
                <dt className="text-xs text-muted-foreground">Total due via PayPal</dt>
                <dd className="mt-1 flex items-baseline justify-center gap-2 tabular-nums">
                  {hasDiscount && (
                    <span className="text-base font-semibold text-muted-foreground line-through">
                      {formatUSD(originalUsdTotal!)}
                    </span>
                  )}
                  <span className="text-3xl font-extrabold text-foreground">
                    {formatUSD(displayUsd)}
                  </span>
                </dd>
                {hasDiscount && (
                  <dd className="mt-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {promoCode ? `Promo ${promoCode} applied · ` : ""}
                    Save {formatUSD(Math.round((originalUsdTotal! - displayUsd) * 100) / 100)}
                  </dd>
                )}
                <dd className="mt-1 text-[11px] text-muted-foreground">Live Production Mode</dd>
              </dl>

              <button
                type="button"
                disabled={loading}
                onClick={() => void handlePayPalCheckout()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#FFC439] px-4 py-3.5 text-sm font-bold text-[#003087] shadow-sm transition-all hover:bg-[#F4BA2F] disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="size-5 animate-spin text-[#003087]" />
                    <span>
                      {capturedTokenRef.current ? "Activating plan..." : "Redirecting to PayPal..."}
                    </span>
                  </>
                ) : (
                  <>
                    <OfficialPaymentLogo method="paypal" size="sm" />
                    <span>Checkout</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <CheckCircle2 className="size-14 text-primary" />
              <h3 className="text-lg font-semibold">Payment successful — {planName} is active</h3>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <Button
                  onClick={() => {
                    onOpenChange(false);
                    void navigate({ to: "/dashboard" });
                  }}
                >
                  Go to workspace
                </Button>
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  Stay on Billing
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
