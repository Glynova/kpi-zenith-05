import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pencil, Plus, QrCode, Trash2, Wifi } from "lucide-react";

import { ImageUpload } from "@/components/image-upload";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  METALLIC_FINISH_KEYS,
  METALLIC_FINISHES,
  cardSupportsQrCode,
  sanitizeCardQrCodeUrl,
  type CardBalanceSummary,
  type FinanceCard,
  type FinanceCardKind,
  type MetallicFinish,
} from "@/lib/money-projection";
import { cn } from "@/lib/utils";

const KIND_LABELS: Record<FinanceCardKind, string> = {
  cash: "Cash",
  ewallet: "E-Wallet",
  bank: "Bank account",
  credit: "Credit card",
};

function EmvChip({ fill }: { fill: string }) {
  return (
    <svg
      width="34"
      height="25"
      viewBox="0 0 34 25"
      fill="none"
      aria-hidden="true"
      className="shrink-0 opacity-90 drop-shadow-[0_1px_1px_rgba(0,0,0,0.28)]"
    >
      <rect x="0.75" y="0.75" width="32.5" height="23.5" rx="4.25" fill={fill} fillOpacity="0.92" />
      <rect x="0.75" y="0.75" width="32.5" height="23.5" rx="4.25" stroke="rgba(0,0,0,0.28)" />
      <path
        d="M11 1v23M23 1v23M1 9h10M1 16h10M23 9h10M23 16h10M11 12.5h12"
        stroke="rgba(0,0,0,0.24)"
        strokeWidth="1"
      />
    </svg>
  );
}

function MetallicCardFace({
  name,
  subtitle,
  balanceText,
  kindLabel,
  last4,
  holderName,
  finish,
  selected,
  onSelect,
  onEdit,
  editDisabled,
  badgeText,
  hasQrCode,
}: {
  name: string;
  subtitle: string;
  balanceText: string;
  kindLabel: string;
  last4?: string;
  holderName?: string;
  finish: MetallicFinish;
  selected: boolean;
  onSelect: () => void;
  onEdit?: () => void;
  editDisabled?: boolean;
  badgeText?: string;
  hasQrCode?: boolean;
}) {
  const theme = METALLIC_FINISHES[finish];
  return (
    <div
      className={cn(
        "group relative flex h-[176px] w-[286px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-[20px] border p-5 text-left transition duration-200 sm:h-[188px] sm:w-[316px]",
        theme.surfaceClass,
        theme.borderClass,
        theme.textClass,
        selected
          ? "ring-2 ring-primary ring-offset-2 ring-offset-background shadow-[0_18px_36px_-14px_rgba(0,0,0,0.55)]"
          : "opacity-92 shadow-[0_10px_24px_-14px_rgba(0,0,0,0.45)] hover:-translate-y-0.5 hover:opacity-100",
      )}
    >
      {/* Brushed metallic sheen layer */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60 transition-opacity duration-300 group-hover:opacity-90"
        style={{
          backgroundImage: `linear-gradient(115deg, transparent 22%, ${theme.sheenColor} 45%, transparent 62%), repeating-linear-gradient(0deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 1px, transparent 1px, transparent 3px)`,
        }}
      />

      <button
        type="button"
        onClick={onSelect}
        className="absolute inset-0 z-0 cursor-pointer rounded-[20px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label={`Select ${name}`}
        aria-pressed={selected}
      />

      <div className="relative z-10 flex items-start justify-between gap-2 pointer-events-none">
        <div className="min-w-0">
          <p
            className={cn("truncate text-[11px] font-semibold tracking-wide", theme.mutedTextClass)}
          >
            {subtitle}
          </p>
          <p className="mt-0.5 truncate font-display text-[15px] font-bold leading-tight">{name}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {hasQrCode && (
            <span
              title="Store payment QR uploaded"
              aria-label="Store payment QR uploaded"
              className="grid size-6 place-items-center rounded-md bg-black/15 text-current backdrop-blur-sm"
            >
              <QrCode className="size-3.5" />
            </span>
          )}
          {badgeText ? (
            <span className={cn("text-[11px] font-semibold tracking-wide", theme.mutedTextClass)}>
              {badgeText}
            </span>
          ) : (
            <Wifi className={cn("size-4 rotate-90 opacity-75", theme.mutedTextClass)} />
          )}
          {onEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              disabled={editDisabled}
              title={editDisabled ? "Renew in Billing to edit cards" : undefined}
              aria-label={`Edit ${name}`}
              className="pointer-events-auto grid size-7 cursor-pointer place-items-center rounded-lg bg-black/15 text-current opacity-80 backdrop-blur-sm transition hover:bg-black/30 hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Pencil className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="relative z-10 flex items-center gap-3 pointer-events-none">
        <EmvChip fill={theme.chipFill} />
        <p className="truncate font-display text-[24px] font-extrabold tracking-tight tabular-nums sm:text-[26px]">
          {balanceText}
        </p>
      </div>

      <div className="relative z-10 flex items-end justify-between gap-2 pointer-events-none">
        <div className="min-w-0">
          <p
            className={cn(
              "truncate text-[12px] font-medium tabular-nums tracking-wider",
              theme.mutedTextClass,
            )}
          >
            {last4 ? `•••• •••• •••• ${last4}` : holderName || "Business account"}
          </p>
        </div>
        <span
          className={cn("shrink-0 text-[11px] font-semibold tracking-wide", theme.mutedTextClass)}
        >
          {kindLabel}
        </span>
      </div>
    </div>
  );
}

export function MetallicCardDeck({
  cards,
  selectedCardId,
  onSelectCard,
  onEditCard,
  onAddCard,
  formatMoney,
  readOnly = false,
}: {
  cards: CardBalanceSummary[];
  selectedCardId: string;
  onSelectCard: (id: string) => void;
  onEditCard: (card: FinanceCard) => void;
  onAddCard: () => void;
  formatMoney: (amount: number) => string;
  readOnly?: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const totalBalance = cards.reduce((sum, c) => sum + c.currentBalance, 0);

  function scrollByCards(direction: -1 | 1) {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * 332, behavior: "smooth" });
  }

  return (
    <section aria-label="Accounts and metallic bank cards" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-[17px] font-bold text-foreground">Account deck</h2>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="hidden size-9 rounded-lg sm:inline-flex"
            onClick={() => scrollByCards(-1)}
            aria-label="Scroll cards left"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="hidden size-9 rounded-lg sm:inline-flex"
            onClick={() => scrollByCards(1)}
            aria-label="Scroll cards right"
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onAddCard}
            disabled={readOnly}
            title={readOnly ? "Renew in Billing to add cards" : undefined}
            className="h-9 gap-1.5 rounded-lg px-3 text-xs font-semibold"
          >
            <Plus className="size-3.5" />
            Add card
          </Button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 pt-1"
      >
        <MetallicCardFace
          name="All accounts"
          subtitle="Combined liquid cash"
          balanceText={formatMoney(totalBalance)}
          kindLabel={`${cards.length} ${cards.length === 1 ? "card" : "cards"}`}
          holderName="Consolidated view"
          finish="obsidian"
          badgeText="Total"
          selected={selectedCardId === "all"}
          onSelect={() => onSelectCard("all")}
        />

        {cards.map((card) => (
          <MetallicCardFace
            key={card.id}
            name={card.name}
            subtitle={card.institution || KIND_LABELS[card.kind]}
            balanceText={formatMoney(card.currentBalance)}
            kindLabel={KIND_LABELS[card.kind]}
            last4={card.last4}
            holderName={card.holderName}
            finish={card.finish}
            hasQrCode={cardSupportsQrCode(card.kind) && Boolean(card.qrCodeUrl)}
            selected={selectedCardId === card.id}
            onSelect={() => onSelectCard(card.id)}
            onEdit={() => onEditCard(card)}
            editDisabled={readOnly}
          />
        ))}

        <button
          type="button"
          onClick={onAddCard}
          disabled={readOnly}
          title={readOnly ? "Renew in Billing to add bank cards" : undefined}
          className="flex h-[176px] w-[200px] shrink-0 snap-start cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border border-dashed border-border bg-card/60 px-4 text-center text-muted-foreground transition hover:border-primary/50 hover:bg-card hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-[188px] sm:w-[220px]"
        >
          <span className="grid size-10 place-items-center rounded-xl bg-muted text-foreground">
            <Plus className="size-5" />
          </span>
          <span className="text-sm font-semibold text-foreground">Add bank card</span>
        </button>
      </div>
    </section>
  );
}

export function FinanceCardDialog({
  open,
  onOpenChange,
  initialCard,
  businessId,
  onSave,
  onDelete,
  formatMoney,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialCard: FinanceCard | null;
  businessId?: string | null;
  onSave: (card: FinanceCard) => void;
  onDelete?: (cardId: string) => void;
  formatMoney: (amount: number) => string;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<FinanceCardKind>("bank");
  const [institution, setInstitution] = useState("");
  const [last4, setLast4] = useState("");
  const [holderName, setHolderName] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0");
  const [finish, setFinish] = useState<MetallicFinish>("slate");
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialCard) {
      setName(initialCard.name);
      setKind(initialCard.kind);
      setInstitution(initialCard.institution ?? "");
      setLast4(initialCard.last4 ?? "");
      setHolderName(initialCard.holderName ?? "");
      setOpeningBalance(String(initialCard.openingBalance ?? 0));
      setFinish(initialCard.finish);
      setQrCodeUrl(cardSupportsQrCode(initialCard.kind) ? (initialCard.qrCodeUrl ?? null) : null);
    } else {
      setName("");
      setKind("bank");
      setInstitution("");
      setLast4("");
      setHolderName("");
      setOpeningBalance("0");
      setFinish("gold");
      setQrCodeUrl(null);
    }
  }, [open, initialCard]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    const cleanLast4 = last4.replace(/\D/g, "").slice(-4);
    const parsedOpening = Number(openingBalance);
    const linkedChannel =
      initialCard?.linkedChannel !== undefined ? initialCard.linkedChannel : null;
    const sanitizedQr = cardSupportsQrCode(kind) ? sanitizeCardQrCodeUrl(qrCodeUrl) : undefined;

    onSave({
      id: initialCard?.id ?? `card-${Date.now()}`,
      name: cleanName,
      kind,
      linkedChannel,
      institution: institution.trim() || undefined,
      last4: cleanLast4 || undefined,
      holderName: holderName.trim() || undefined,
      openingBalance: Number.isFinite(parsedOpening) ? parsedOpening : 0,
      finish,
      isDefault: initialCard?.isDefault,
      ...(sanitizedQr ? { qrCodeUrl: sanitizedQr } : {}),
    });
    onOpenChange(false);
  }

  const previewTheme = METALLIC_FINISHES[finish];
  const supportsQr = cardSupportsQrCode(kind);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] gap-4 overflow-y-auto p-5 sm:p-6 md:max-w-[780px] md:overflow-visible">
        <DialogHeader>
          <DialogTitle className="font-display text-lg font-bold">
            {initialCard ? "Edit card & finish" : "Add bank card"}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-[296px_1fr] md:items-start">
            {/* Left column: live metallic preview, finish swatches, and optional E-Wallet QR */}
            <div className="space-y-3.5">
              <div
                className={cn(
                  "relative flex h-[144px] w-full flex-col justify-between overflow-hidden rounded-2xl border p-4",
                  previewTheme.surfaceClass,
                  previewTheme.borderClass,
                  previewTheme.textClass,
                )}
              >
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 opacity-55"
                  style={{
                    backgroundImage: `linear-gradient(115deg, transparent 22%, ${previewTheme.sheenColor} 45%, transparent 62%), repeating-linear-gradient(0deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 1px, transparent 1px, transparent 3px)`,
                  }}
                />
                <div className="relative z-10 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p
                      className={cn(
                        "truncate text-[11px] font-semibold",
                        previewTheme.mutedTextClass,
                      )}
                    >
                      {institution.trim() || KIND_LABELS[kind]}
                    </p>
                    <p className="truncate font-display text-sm font-bold">
                      {name.trim() || "Account name"}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-[11px] font-semibold",
                      previewTheme.mutedTextClass,
                    )}
                  >
                    {previewTheme.label}
                  </span>
                </div>
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <EmvChip fill={previewTheme.chipFill} />
                    <span className="truncate font-display text-lg font-extrabold tabular-nums">
                      {formatMoney(
                        Number.isFinite(Number(openingBalance)) ? Number(openingBalance) : 0,
                      )}
                    </span>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-xs font-medium tabular-nums",
                      previewTheme.mutedTextClass,
                    )}
                  >
                    {last4.replace(/\D/g, "").slice(-4)
                      ? `•••• ${last4.replace(/\D/g, "").slice(-4)}`
                      : holderName.trim() || KIND_LABELS[kind]}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Metallic finish</Label>
                <div className="grid grid-cols-6 gap-2">
                  {METALLIC_FINISH_KEYS.map((key) => {
                    const preset = METALLIC_FINISHES[key];
                    const active = finish === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFinish(key)}
                        title={preset.label}
                        aria-label={preset.label}
                        aria-pressed={active}
                        className={cn(
                          "h-9 w-full cursor-pointer rounded-lg border transition",
                          preset.swatchClass,
                          active
                            ? "border-primary ring-2 ring-primary ring-offset-2 ring-offset-background"
                            : "border-border opacity-85 hover:opacity-100",
                        )}
                      />
                    );
                  })}
                </div>
              </div>

              {supportsQr && (
                <div className="space-y-1.5">
                  <Label htmlFor="finance-card-qr">Payment QR code (optional)</Label>
                  <ImageUpload
                    id="finance-card-qr"
                    variant="dropzone"
                    compact
                    businessId={businessId}
                    value={qrCodeUrl}
                    onChange={setQrCodeUrl}
                    pathPrefix="card-qr"
                    hint="Upload payment QR"
                    subHint="PNG, JPG, or WEBP"
                  />
                </div>
              )}
            </div>

            {/* Right column: account details in 3 balanced rows */}
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="finance-card-name">Card / wallet name</Label>
                  <Input
                    id="finance-card-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. BDO Operating"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="finance-card-kind">Account type</Label>
                  <select
                    id="finance-card-kind"
                    value={kind}
                    onChange={(e) => setKind(e.target.value as FinanceCardKind)}
                    className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="bank">Bank account</option>
                    <option value="ewallet">E-Wallet</option>
                    <option value="cash">Cash drawer</option>
                    <option value="credit">Credit card</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="finance-card-inst">Bank / provider</Label>
                  <Input
                    id="finance-card-inst"
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    placeholder="e.g. BPI, UnionBank"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="finance-card-last4">Last 4 digits (optional)</Label>
                  <Input
                    id="finance-card-last4"
                    value={last4}
                    inputMode="numeric"
                    maxLength={4}
                    onChange={(e) => setLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                    placeholder="4829"
                    className="tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="finance-card-holder">Label / cardholder</Label>
                  <Input
                    id="finance-card-holder"
                    value={holderName}
                    onChange={(e) => setHolderName(e.target.value)}
                    placeholder="e.g. Main branch"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="finance-card-opening">Opening balance</Label>
                  <Input
                    id="finance-card-opening"
                    type="number"
                    step="0.01"
                    value={openingBalance}
                    onChange={(e) => setOpeningBalance(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
              </div>

              {supportsQr && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  This wallet appears in POS E-wallet and Payroll dropdowns even without a QR code.
                  Uploading a QR shows it for customer scanning during POS checkout.
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="flex-row items-center justify-between gap-2 border-t border-border pt-4 sm:justify-between">
            {initialCard && !initialCard.isDefault && onDelete ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  onDelete(initialCard.id);
                  onOpenChange(false);
                }}
                className="gap-1.5 whitespace-nowrap text-destructive hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="size-4" />
                Remove
              </Button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className="whitespace-nowrap"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="whitespace-nowrap">
                {initialCard ? "Save changes" : "Add card"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
