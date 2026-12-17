import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ImagePlus, Loader2, QrCode, RefreshCw, Wallet } from "lucide-react";

import { useImageSrc } from "@/components/image-upload";
import type { FinanceCard } from "@/lib/money-projection";
import { cn } from "@/lib/utils";

export function PosWalletQrDisplay({
  cards,
  selectedCardId,
  onSelectCard,
  onSwitchToCaptureRef,
  loading = false,
}: {
  cards: FinanceCard[];
  selectedCardId: string;
  onSelectCard: (cardId: string) => void;
  onSwitchToCaptureRef: () => void;
  loading?: boolean;
}) {
  const activeCard = cards.find((c) => c.id === selectedCardId) ?? cards[0] ?? null;
  const [retryCount, setRetryCount] = useState(0);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const qrSrc = useImageSrc(activeCard?.qrCodeUrl ?? null, retryCount);

  if (loading && cards.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 border-t border-border/80 pt-4">
        <div className="flex size-56 items-center justify-center rounded-xl border border-border bg-muted/40">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
        <span className="text-xs text-muted-foreground">Loading store QR codes...</span>
      </div>
    );
  }

  if (!activeCard) {
    return (
      <div className="space-y-3 border-t border-border/80 pt-4">
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/25 px-4 py-6 text-center">
          <span className="grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground">
            <QrCode className="size-5" />
          </span>
          <div className="space-y-1">
            <span className="block text-sm font-semibold text-foreground">
              No store QR code uploaded yet
            </span>
            <span className="block text-xs text-muted-foreground">
              Add a payment QR code to an E-Wallet or Bank card in Money so customers can scan it
              here.
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={onSwitchToCaptureRef}
              className="inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-xs hover:opacity-95"
            >
              <ImagePlus className="size-3.5" />
              Upload payment screenshot instead
            </button>
            <Link
              to="/money"
              className="inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-card px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted/60"
            >
              <Wallet className="size-3.5" />
              Open Money
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const cardMeta = [
    activeCard.institution,
    activeCard.holderName,
    activeCard.last4 ? `•••• ${activeCard.last4}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const hasLoadError = Boolean(qrSrc && failedSrc === qrSrc);

  return (
    <div className="space-y-4 border-t border-border/80 pt-4 text-center">
      {cards.length > 1 && (
        <div
          role="group"
          aria-label="Choose receiving QR account"
          className="flex flex-wrap items-center justify-center gap-1.5"
        >
          {cards.map((card) => {
            const active = card.id === activeCard.id;
            return (
              <button
                key={card.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFailedSrc(null);
                  onSelectCard(card.id);
                }}
                className={cn(
                  "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors",
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-border bg-card text-muted-foreground hover:border-border/80 hover:text-foreground",
                )}
              >
                <span className="truncate">{card.name}</span>
                {card.institution && (
                  <span
                    className={cn(
                      "hidden text-[11px] sm:inline",
                      active ? "text-primary-foreground/80" : "text-muted-foreground",
                    )}
                  >
                    · {card.institution}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-0.5">
        <p className="font-display text-sm font-bold text-foreground">{activeCard.name}</p>
        <p className="text-xs text-muted-foreground">
          {cardMeta || (activeCard.kind === "ewallet" ? "E-Wallet account" : "Bank account")}
        </p>
      </div>

      {/* White matte presentation frame ensures smartphone cameras scan reliably in light or dark mode */}
      <div className="mx-auto flex size-60 items-center justify-center overflow-hidden rounded-xl border border-border bg-white p-3.5 shadow-xs sm:size-64">
        {qrSrc && !hasLoadError ? (
          <img
            src={qrSrc}
            alt={`${activeCard.name} payment QR code`}
            referrerPolicy="no-referrer"
            onError={() => setFailedSrc(qrSrc)}
            className="size-full object-contain"
          />
        ) : hasLoadError ? (
          <div className="flex flex-col items-center gap-2 px-4 text-center text-zinc-700">
            <QrCode className="size-7 text-zinc-400" />
            <span className="text-xs font-medium">Could not display QR image</span>
            <button
              type="button"
              onClick={() => {
                setFailedSrc(null);
                setRetryCount((n) => n + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-900 hover:bg-zinc-100"
            >
              <RefreshCw className="size-3.5" />
              Reload QR
            </button>
          </div>
        ) : (
          <Loader2 className="size-6 animate-spin text-zinc-400" />
        )}
      </div>

      <div className="flex flex-col items-center gap-2">
        <p className="text-xs text-muted-foreground">
          Ask your customer to scan this code, then confirm the reference number below.
        </p>
        <button
          type="button"
          onClick={onSwitchToCaptureRef}
          className="inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-1.5 text-xs font-semibold text-foreground hover:bg-muted/60"
        >
          <ImagePlus className="size-3.5 text-primary" />
          Upload payment screenshot to fill reference
        </button>
      </div>
    </div>
  );
}
