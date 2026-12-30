import { Check } from "lucide-react";

import {
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { sanitizeCardQrCodeUrl, type FinanceCard } from "@/lib/money-projection";

export function formatEwalletCardMeta(card: FinanceCard): string | null {
  const parts = [
    card.institution?.trim() || null,
    card.last4?.trim() ? `•••• ${card.last4.trim()}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function EwalletAccountMenuItems({
  cards,
  selectedCardId,
  onSelectCard,
  showQrHint = false,
}: {
  cards: readonly FinanceCard[];
  selectedCardId?: string | null;
  onSelectCard: (card: FinanceCard) => void;
  showQrHint?: boolean;
}) {
  return (
    <>
      <DropdownMenuLabel className="px-2.5 py-1.5 text-xs font-semibold text-muted-foreground">
        Choose E-wallet account
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      {cards.map((card) => {
        const selected = selectedCardId === card.id;
        const meta = formatEwalletCardMeta(card);
        const hasQr = Boolean(sanitizeCardQrCodeUrl(card.qrCodeUrl));
        const subParts = [meta, showQrHint && hasQr ? "QR" : null].filter(Boolean);
        return (
          <DropdownMenuItem
            key={card.id}
            onClick={() => onSelectCard(card)}
            className="flex min-h-10 cursor-pointer items-center justify-between gap-3 px-2.5 py-2"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-foreground">
                {card.name}
              </span>
              {subParts.length > 0 && (
                <span className="block truncate text-xs text-muted-foreground">
                  {subParts.join(" · ")}
                </span>
              )}
            </span>
            {selected ? (
              <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />
            ) : null}
          </DropdownMenuItem>
        );
      })}
    </>
  );
}
