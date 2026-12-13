import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { OfficialPaymentLogo } from "@/components/payment-logos";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getPlanQrPhStatus, startPlanQrPh } from "@/lib/billing.functions";
import { formatUSD, type AllAccessSlug } from "@/lib/billing";

type Props = {
  businessId: string;
  planSlug: AllAccessSlug;
  planName: string;
  termLabel?: string;
  usdTotal?: number;
  promoCode?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPaid?: () => void;
};

type Qr = {
  checkoutId: string;
  qrImage: string;
  amountCentavos: number;
  usdAmount?: number;
  fxRate?: number;
  minimumApplied?: boolean;
  expiresAt: string;
  mode: string;
};

/**
 * Shows the PayMongo QR Ph code for the selected All-Access billing term. It only
 * READS status; the plan is activated by the verified PayMongo webhook on the server.
 */
export function PlanQrPhDialog({
  businessId,
  planSlug,
  planName,
  termLabel,
  usdTotal,
  promoCode,
  open,
  onOpenChange,
  onPaid,
}: Props) {
  const navigate = useNavigate();
  const start = useServerFn(startPlanQrPh);
  const status = useServerFn(getPlanQrPhStatus);
  const [qr, setQr] = useState<Qr | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "pending" | "paid" | "expired" | "failed">("idle");
  const [left, setLeft] = useState(0);
  const paidOnce = useRef(false);

  const generate = useCallback(async () => {
    setLoading(true);
    setError(null);
    setState("idle");
    setQr(null);
    try {
      const res = (await start({
        data: {
          businessId,
          planSlug,
          ...(promoCode ? { promoCode } : {}),
        },
      })) as Qr | undefined;
      if (!res?.qrImage || !res.checkoutId)
        throw new Error("No QR code was returned. Please try again.");
      setQr(res);
      setState("pending");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the QR code");
    } finally {
      setLoading(false);
    }
  }, [start, businessId, planSlug, promoCode]);

  useEffect(() => {
    if (open) {
      paidOnce.current = false;
      void generate();
    } else {
      setQr(null);
      setState("idle");
      setError(null);
    }
  }, [open, generate]);

  // Poll server status (set only by the verified webhook).
  useEffect(() => {
    if (!qr || state !== "pending") return;
    const id = setInterval(async () => {
      try {
        const r = await status({ data: { businessId, checkoutId: qr.checkoutId } });
        if (r.status === "succeeded" && !paidOnce.current) {
          paidOnce.current = true;
          setState("paid");
          onPaid?.();
        } else if (r.status === "failed") {
          setState("failed");
          setError(r.failure_reason ?? "Payment failed");
        } else if (r.status === "expired") setState("expired");
      } catch {
        /* keep waiting */
      }
    }, 4000);
    return () => clearInterval(id);
  }, [qr, state, status, businessId, onPaid]);

  useEffect(() => {
    if (!qr || state !== "pending") return;
    const tick = () => {
      const s = Math.max(0, Math.floor((new Date(qr.expiresAt).getTime() - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) setState("expired");
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [qr, state]);

  const amount = qr
    ? (qr.amountCentavos / 100).toLocaleString("en-PH", { style: "currency", currency: "PHP" })
    : "";
  const resolvedUsd = qr?.usdAmount ?? usdTotal;
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <OfficialPaymentLogo method="qrph" size="sm" />
            <span>Pay {planName} with QR Ph</span>
          </DialogTitle>
          <DialogDescription>
            {termLabel ? `${termLabel} term` : "All-Access"}
            {typeof resolvedUsd === "number" && resolvedUsd > 0
              ? ` (${formatUSD(resolvedUsd)} USD converted to PHP)`
              : ""}
            . Scan with GCash, Maya, or any bank app that supports QR Ph.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-4 py-2">
          {loading && <Loader2 className="size-8 animate-spin text-muted-foreground" />}
          {error && state !== "pending" && (
            <span className="text-center text-sm text-destructive">{error}</span>
          )}
          {!loading && (error || state === "failed") && (
            <Button onClick={generate}>Try again</Button>
          )}
          {qr && state === "pending" && (
            <>
              <img
                src={qr.qrImage}
                alt="QR Ph payment code"
                className="size-64 rounded-md border bg-background p-2"
              />
              <div className="space-y-0.5 text-center">
                <span className="block text-2xl font-semibold tabular-nums">{amount}</span>
                {typeof resolvedUsd === "number" && resolvedUsd > 0 && (
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {formatUSD(resolvedUsd)} USD
                    {qr.fxRate ? ` · 1 USD = ₱${qr.fxRate.toFixed(2)}` : ""}
                    {promoCode ? ` · Promo ${promoCode}` : ""}
                  </span>
                )}
                {qr.minimumApplied && (
                  <span className="block text-xs text-muted-foreground">
                    Minimum QR Ph charge of ₱1.00 applies.
                  </span>
                )}
              </div>
              {qr.mode !== "live" && (
                <span className="text-xs text-muted-foreground">
                  Test mode — no real money is charged.
                </span>
              )}
              <span className="text-sm text-muted-foreground tabular-nums">
                Expires in {mm}:{ss} · Waiting for payment…
              </span>
            </>
          )}
          {state === "paid" && (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <CheckCircle2 className="size-14 text-primary" />
              <h3 className="text-lg font-semibold">Payment received — {planName} is active</h3>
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
          {state === "expired" && (
            <div className="flex flex-col items-center gap-3 py-6">
              <span className="text-sm text-muted-foreground">This QR code has expired.</span>
              <Button onClick={generate}>Make a new QR code</Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
