import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Search,
  Home,
  Package,
  ShoppingCart,
  Wallet,
  LayoutGrid,
  Plus,
  Check,
  AlertCircle,
  Wifi,
  Camera,
  Bell,
  Bluetooth,
  Delete,
  Moon,
  Sun,
  ChevronsUpDown,
  Settings,
  LogOut,
  Clock,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import { BrandIdentity, BrandMark } from "@/components/brand-logo";
import { useImageSrc } from "@/components/image-upload";
import { OfflineTopStatusBar, SidebarConnectivityControl } from "@/components/pwa-controls";
import { ExpiredSubscriptionBanner } from "@/components/subscription-read-only";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isBillingRoutePath, isWorkspaceReadOnly } from "@/lib/billing";
import { useBusiness } from "@/lib/business-context";
import { isShiftToggleShortcutEvent } from "@/lib/employee-id";
import { getBackDestinationLabel, navigateBackOrFallback, peekBackTarget } from "@/lib/nav-history";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useShopStore } from "@/lib/shop-store";
import { isRegularTimeClockOnly } from "@/lib/staff-auth";
import { SUBSCRIPTION_READ_ONLY_ERROR } from "@/lib/subscription-guard";
import { useStaffShiftToggle } from "@/lib/use-shift-toggle";
import { useSubscription } from "@/lib/use-subscription";

export type BadgeTone = "green" | "amber" | "red" | "blue" | "slate" | "navy";

const TONE_MAP: Record<BadgeTone, string> = {
  green: "bg-success/12 text-success dark:bg-success/20",
  amber: "bg-warning/15 text-warning dark:bg-warning/20",
  red: "bg-destructive/12 text-destructive dark:bg-destructive/20",
  blue: "bg-secondary text-secondary-foreground",
  slate: "bg-muted text-muted-foreground",
  navy: "bg-pill-active text-pill-active-foreground dark:bg-primary dark:text-primary-foreground",
};

const ICON_TONE_MAP: Record<
  "blue" | "amber" | "green" | "pink" | "violet" | "red" | "slate",
  string
> = {
  blue: "bg-secondary text-secondary-foreground",
  amber: "bg-warning/15 text-warning",
  green: "bg-success/12 text-success",
  pink: "bg-pink-500/12 text-pink-700 dark:bg-pink-500/20 dark:text-pink-300",
  violet: "bg-indigo-500/12 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300",
  red: "bg-destructive/12 text-destructive",
  slate: "bg-muted text-muted-foreground",
};

/** Centered page frame preventing scattered or stretched layouts across viewports */
export function PageStage({
  size = "balanced",
  className,
  children,
}: {
  size?: "narrow" | "balanced" | "wide";
  className?: string;
  children: ReactNode;
}) {
  const sizes = {
    narrow: "mx-auto w-full min-w-0 max-w-[660px]",
    balanced: "mx-auto w-full min-w-0 max-w-[900px]",
    wide: "mx-auto w-full min-w-0 max-w-[1040px]",
  };
  return <div className={cn(sizes[size], "space-y-5 sm:space-y-6", className)}>{children}</div>;
}

/** Inline action container: full-width stack on mobile, clean aligned card bar on tablet & desktop */
export function ActionBar({
  align = "end",
  className,
  children,
}: {
  align?: "start" | "end";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex w-full min-w-0 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center",
        align === "start" ? "sm:justify-start" : "sm:justify-end",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function StatusPill({
  children,
  tone = "slate",
  className,
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full shrink-0 items-center gap-1 break-words rounded-[8px] px-2.5 py-1 text-xs font-bold leading-tight tabular-nums",
        TONE_MAP[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function InlineAddButton({
  label,
  onClick,
  disabled = false,
  title,
  className,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={disabled ? undefined : onClick}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] bg-primary px-3.5 text-xs font-bold text-primary-foreground shadow-[var(--shadow-fab)] hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4 sm:text-sm",
        className,
      )}
    >
      <Plus className="size-4 shrink-0 stroke-[2.4]" />
      {label}
    </button>
  );
}

export function BackHeader({
  title,
  subtitle,
  backTo,
  backLabel,
  onBack,
  hideBack = false,
  right,
}: {
  title: string;
  subtitle?: string;
  backTo?: string;
  backLabel?: string;
  onBack?: () => void;
  hideBack?: boolean;
  right?: ReactNode;
}) {
  const navigate = useNavigate();
  const currentPathname = useRouterState({ select: (s) => s.location.pathname });

  const resolvedDestination = !onBack
    ? (peekBackTarget(currentPathname) ?? backTo ?? "/dashboard")
    : backTo;
  const destinationName = backLabel ?? getBackDestinationLabel(resolvedDestination);
  const buttonText = destinationName ? `Back to ${destinationName}` : "Back";

  function handleBack() {
    if (onBack) {
      onBack();
      return;
    }
    navigateBackOrFallback({
      navigate,
      currentPathname,
      fallbackTo: backTo,
    });
  }

  return (
    <header className="mb-4 min-w-0 max-w-full space-y-2.5 sm:mb-5">
      {(!hideBack || right) && (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          {!hideBack && (
            <button
              type="button"
              onClick={handleBack}
              aria-label={buttonText}
              title={buttonText}
              className="group inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-full border border-border bg-card pl-2 pr-3.5 text-sm font-semibold text-foreground shadow-[var(--shadow-card)] transition-all duration-150 hover:border-primary/45 hover:bg-secondary/70 hover:text-primary active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-accent"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground transition-colors duration-150 group-hover:bg-primary/12 group-hover:text-primary">
                <ArrowLeft className="size-4 stroke-[2.2] transition-transform duration-150 group-hover:-translate-x-0.5" />
              </span>
              <span className="truncate whitespace-nowrap">{buttonText}</span>
            </button>
          )}
          {right && (
            <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
              {right}
            </div>
          )}
        </div>
      )}
      <div className="min-w-0 space-y-1">
        <h1 className="shop-title-fluid min-w-0 font-display font-extrabold leading-tight tracking-tight text-foreground">
          {title}
        </h1>
        {subtitle && (
          <span className="shop-body-fluid block max-w-2xl text-muted-foreground">{subtitle}</span>
        )}
      </div>
    </header>
  );
}

export function SearchField({
  value,
  onChange,
  placeholder = "Search",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <label
      className={cn(
        "flex h-11 w-full min-w-0 items-center gap-3 rounded-[10px] border border-border bg-card px-3.5 shadow-[var(--shadow-card)] transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20",
        className,
      )}
    >
      <Search className="size-[18px] shrink-0 text-muted-foreground" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-w-0 bg-transparent text-sm font-medium text-foreground placeholder:text-muted-foreground focus:outline-none"
      />
    </label>
  );
}

export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  singleRow = false,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  singleRow?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex max-w-full min-w-0 items-center gap-2",
        singleRow ? "no-scrollbar flex-nowrap overflow-x-auto pb-0.5" : "flex-wrap",
      )}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={cn(
              "inline-flex min-h-10 max-w-full shrink-0 cursor-pointer items-center rounded-[10px] px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm",
              singleRow && "whitespace-nowrap",
              active
                ? "bg-pill-active text-pill-active-foreground shadow-xs"
                : "border border-border bg-card text-muted-foreground hover:border-foreground/25 hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function GroupCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "max-w-full min-w-0 overflow-hidden rounded-[12px] border border-border bg-card text-card-foreground shadow-[var(--shadow-card)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function IconTile({
  tone = "blue",
  rounded = "xl",
  children,
}: {
  tone?: "blue" | "amber" | "green" | "pink" | "violet" | "red" | "slate";
  rounded?: "xl" | "full";
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid size-11 shrink-0 place-items-center font-display text-sm font-extrabold",
        rounded === "full" ? "rounded-full" : "rounded-[10px]",
        ICON_TONE_MAP[tone],
      )}
    >
      {children}
    </div>
  );
}

function getShopMonogram(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const clean = name.replace(/[^a-zA-Z0-9]/g, "");
  return (clean.slice(0, 2) || "DS").toUpperCase();
}

export function ShopLogoBadge({
  logoUrl,
  name,
  size = "md",
  inverse = false,
  className,
}: {
  logoUrl?: string | null;
  name: string;
  size?: "xs" | "sm" | "md" | "lg";
  inverse?: boolean;
  className?: string;
}) {
  const src = useImageSrc(logoUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const sizeClasses = {
    xs: "size-7 rounded-[6px] text-[10px]",
    sm: "size-9 rounded-[8px] text-xs",
    md: "size-11 rounded-[10px] text-sm",
    lg: "size-14 rounded-[12px] text-base",
  };

  const showImg = Boolean(src && !imgFailed);

  return (
    <span
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden font-display font-extrabold tracking-tight select-none",
        sizeClasses[size],
        showImg
          ? inverse
            ? "bg-white/95 ring-1 ring-white/25"
            : "bg-white ring-1 ring-border/80 dark:bg-card"
          : inverse
            ? "bg-white/15 text-white ring-1 ring-white/20"
            : "bg-secondary text-primary ring-1 ring-border/80 dark:text-blue-200",
        className,
      )}
    >
      {showImg && src ? (
        <img
          src={src}
          alt={name || "Shop logo"}
          decoding="async"
          onError={() => setImgFailed(true)}
          className="size-full object-cover"
        />
      ) : (
        <span>{getShopMonogram(name || "My Shop")}</span>
      )}
    </span>
  );
}

export function ListRow({
  leading,
  title,
  subtitle,
  trailing,
  onClick,
  disabled = false,
  showChevron = false,
  className,
}: {
  leading?: ReactNode;
  title: string;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  showChevron?: boolean;
  className?: string;
}) {
  const isInteractive = Boolean(onClick) && !disabled;
  const Wrapper = onClick || disabled ? "button" : "div";
  return (
    <Wrapper
      type={Wrapper === "button" ? "button" : undefined}
      disabled={Wrapper === "button" ? disabled : undefined}
      aria-disabled={disabled || undefined}
      onClick={isInteractive ? onClick : undefined}
      className={cn(
        "flex w-full min-w-0 max-w-full items-center justify-between gap-3 border-b border-divider px-4 py-3.5 text-left last:border-b-0 sm:px-5",
        isInteractive && "cursor-pointer hover:bg-muted/50 active:bg-muted",
        disabled && "cursor-default opacity-80",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-3.5">
        {leading}
        <div className="min-w-0 flex-1">
          <span className="block break-words text-[15px] font-bold leading-snug text-foreground">
            {title}
          </span>
          {subtitle && (
            <span className="mt-0.5 block break-words text-xs font-medium leading-snug text-muted-foreground">
              {subtitle}
            </span>
          )}
        </div>
      </div>
      <div className="flex max-w-[46%] shrink-0 items-center justify-end gap-2 text-right">
        {trailing}
        {showChevron && !disabled && (
          <ChevronRight className="size-4.5 shrink-0 text-muted-foreground" />
        )}
      </div>
    </Wrapper>
  );
}

/** Mobile-only floating thumb pill; on tablet & desktop actions live cleanly inside headers/cards */
export function FabPill({
  label,
  onClick,
  disabled = false,
  title,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={disabled ? undefined : onClick}
      className="shop-fab fixed bottom-24 right-5 z-30 inline-flex h-12 items-center gap-2 whitespace-nowrap rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 md:hidden"
    >
      <Plus className="size-4 stroke-[2.5]" />
      {label}
    </button>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = "button",
  disabled,
  title,
  variant = "primary",
  inline = false,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
  title?: string;
  variant?: "primary" | "navy" | "white" | "soft" | "danger";
  inline?: boolean;
  className?: string;
}) {
  const variants = {
    primary: "bg-primary text-primary-foreground shadow-[var(--shadow-fab)] hover:opacity-95",
    navy: "bg-pill-active text-pill-active-foreground shadow-xs hover:opacity-90 dark:bg-primary dark:text-primary-foreground",
    white: "border border-border bg-card text-foreground hover:bg-muted/60",
    soft: "bg-secondary text-secondary-foreground hover:bg-accent",
    danger: "bg-destructive text-destructive-foreground shadow-xs hover:opacity-95",
  };

  return (
    <button
      type={type}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 max-w-full cursor-pointer items-center justify-center gap-2 rounded-[10px] px-5 py-2.5 text-center font-display text-sm font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-50",
        inline ? "w-full sm:w-auto sm:min-w-[180px]" : "w-full",
        variants[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Crisp deterministic SVG QR Code graphic matching Y3 Pay with GCash */
export function QrCodeSvg({ value, size = 180 }: { value: string; size?: number }) {
  const gridSize = 21;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  function isFinder(r: number, c: number) {
    const inTopLeft = r < 7 && c < 7;
    const inTopRight = r < 7 && c >= gridSize - 7;
    const inBottomLeft = r >= gridSize - 7 && c < 7;
    if (!inTopLeft && !inTopRight && !inBottomLeft) return null;
    const lr = r >= gridSize - 7 ? r - (gridSize - 7) : r;
    const lc = c >= gridSize - 7 ? c - (gridSize - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  }

  const cells: { r: number; c: number }[] = [];
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      const finder = isFinder(r, c);
      if (finder === true) {
        cells.push({ r, c });
      } else if (finder === null) {
        if ((r === 7 && c < 8) || (c === 7 && r < 8)) continue;
        if ((r === 7 && c >= gridSize - 8) || (c === gridSize - 8 && r < 8)) continue;
        if ((r === gridSize - 8 && c < 8) || (c === 7 && r >= gridSize - 8)) continue;
        const seed = Math.imul(hash ^ (r * 31 + c * 17), 2654435761) >>> 0;
        if (seed % 5 <= 2) cells.push({ r, c });
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${gridSize + 2} ${gridSize + 2}`}
      className="rounded-[12px] border border-border bg-white p-2"
      role="img"
      aria-label={`QR Ph code for ${value}`}
    >
      <rect width={gridSize + 2} height={gridSize + 2} fill="#FFFFFF" />
      {cells.map((cell) => (
        <rect
          key={`${cell.r}-${cell.c}`}
          x={cell.c + 1}
          y={cell.r + 1}
          width="0.92"
          height="0.92"
          rx="0.14"
          fill="#0F172A"
        />
      ))}
    </svg>
  );
}

/** L2 Staff / Manager PIN keypad sheet supporting 4 to 6 digit PINs */
export function ManagerPinModal({
  open,
  title = "Manager approval",
  reason = "Enter your 4 to 6 digit PIN",
  confirmLabel = "Verify PIN",
  onClose,
  onApproved,
  onVerifyPin,
}: {
  open: boolean;
  title?: string;
  reason?: string;
  confirmLabel?: string;
  onClose: () => void;
  onApproved: (pin: string) => void;
  onVerifyPin?: (pin: string) => Promise<boolean | string> | boolean | string;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (!open) {
      setPin("");
      setError("");
      setChecking(false);
    }
  }, [open]);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (checking) return;
      if (candidate.length < 4 || candidate.length > 6) {
        setError("Enter 4 to 6 digits.");
        return;
      }
      setError("");
      setChecking(true);
      try {
        const res = onVerifyPin ? await onVerifyPin(candidate) : true;
        if (res === true) {
          setPin("");
          onApproved(candidate);
        } else {
          setError(typeof res === "string" && res.trim() ? res : "Invalid PIN.");
          setPin("");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not verify PIN.");
        setPin("");
      } finally {
        setChecking(false);
      }
    },
    [checking, onVerifyPin, onApproved],
  );

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        if (!checking) {
          setError("");
          setPin((prev) => `${prev}${e.key}`.slice(0, 6));
        }
        return;
      }
      if (e.key === "Backspace") {
        e.preventDefault();
        if (!checking) {
          setError("");
          setPin((prev) => prev.slice(0, -1));
        }
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        if (pin.length >= 4 && !checking) {
          void submitPin(pin);
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, checking, pin, onClose, submitPin]);

  if (!open) return null;

  function pushDigit(d: string) {
    if (checking) return;
    setError("");
    setPin((prev) => `${prev}${d}`.slice(0, 6));
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-0 backdrop-blur-xs sm:items-center sm:p-6">
      <div className="max-h-[92dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-card px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 text-card-foreground shadow-2xl sm:rounded-[14px] sm:border sm:p-6">
        <div
          aria-hidden="true"
          className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
        />
        <div className="text-center">
          <h2 className="font-display text-xl font-extrabold text-foreground">{title}</h2>
          {reason && (
            <span className="mt-1 block text-xs font-medium text-muted-foreground">{reason}</span>
          )}
          <div className="mt-5 flex items-center justify-center gap-2.5">
            {[0, 1, 2, 3, 4, 5].map((idx) => (
              <span
                key={idx}
                className={cn(
                  "size-3.5 rounded-full border-2 transition",
                  idx < pin.length
                    ? "border-primary bg-primary"
                    : idx < 4
                      ? "border-border bg-card"
                      : "border-dashed border-border/70 bg-transparent",
                )}
              />
            ))}
          </div>
          <span className="mt-2 block text-xs font-medium tabular-nums text-muted-foreground">
            {pin.length}/6 digits (4–6 digits)
          </span>
          {error ? (
            <span className="mt-1.5 block text-xs font-semibold text-destructive">{error}</span>
          ) : checking ? (
            <span className="mt-1.5 block text-xs text-muted-foreground">Verifying PIN...</span>
          ) : null}
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button
              key={d}
              type="button"
              disabled={checking}
              onClick={() => pushDigit(d)}
              className="grid h-13 place-items-center rounded-[10px] bg-muted font-display text-lg font-extrabold tabular-nums text-foreground hover:bg-secondary disabled:opacity-50"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            disabled={checking}
            onClick={onClose}
            className="grid h-13 place-items-center rounded-[10px] text-sm font-bold text-muted-foreground hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => pushDigit("0")}
            className="grid h-13 place-items-center rounded-[10px] bg-muted font-display text-lg font-extrabold tabular-nums text-foreground hover:bg-secondary disabled:opacity-50"
          >
            0
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => {
              setError("");
              setPin((p) => p.slice(0, -1));
            }}
            aria-label="Delete digit"
            className="grid h-13 place-items-center rounded-[10px] bg-muted text-muted-foreground hover:bg-secondary disabled:opacity-50"
          >
            <Delete className="size-5" />
          </button>
        </div>

        <button
          type="button"
          disabled={checking || pin.length < 4}
          onClick={() => void submitPin(pin)}
          className="mt-3 flex h-12 w-full items-center justify-center rounded-[10px] bg-primary font-display text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {checking ? "Verifying..." : confirmLabel}
        </button>
      </div>
    </div>
  );
}

/** Y19 / Y20 / Y21 OS Permission Prompt Card */
export function PermissionPromptModal({
  kind,
  open,
  onClose,
  onAllow,
}: {
  kind: "camera" | "notifications" | "bluetooth";
  open: boolean;
  onClose: () => void;
  onAllow: () => void;
}) {
  if (!open) return null;

  const copy = {
    camera: {
      icon: Camera,
      title: "Allow camera",
      body: "Use your camera to scan item barcodes and speed up checkout.",
      cta: "Allow camera",
      tone: ICON_TONE_MAP.blue,
    },
    notifications: {
      icon: Bell,
      title: "Allow notifications",
      body: "Get alerts when stock runs low, a bill is due, or a customer pays.",
      cta: "Allow notifications",
      tone: ICON_TONE_MAP.amber,
    },
    bluetooth: {
      icon: Bluetooth,
      title: "Allow Bluetooth",
      body: "Connect nearby thermal receipt printers to print paper receipts.",
      cta: "Allow Bluetooth",
      tone: ICON_TONE_MAP.green,
    },
  }[kind];

  const Icon = copy.icon;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-0 backdrop-blur-xs sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-card px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 text-center text-card-foreground shadow-2xl sm:rounded-[14px] sm:border sm:p-7">
        <div
          aria-hidden="true"
          className="mx-auto mb-4 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
        />
        <div className={cn("mx-auto grid size-16 place-items-center rounded-[12px]", copy.tone)}>
          <Icon className="size-8" />
        </div>
        <h2 className="mt-5 font-display text-2xl font-extrabold text-foreground">{copy.title}</h2>
        <div className="mt-6 space-y-2.5">
          <PrimaryButton onClick={onAllow}>{copy.cta}</PrimaryButton>
          <PrimaryButton variant="white" onClick={onClose}>
            Not now
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

export function ShopLoadingState({ label = "Getting your numbers..." }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="mx-auto w-full min-w-0 max-w-[960px] space-y-5 py-2 sm:space-y-6"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-40 animate-pulse rounded-lg bg-muted" />
          <div className="h-4 w-56 max-w-[65vw] animate-pulse rounded-md bg-muted/70" />
        </div>
        <div className="h-11 w-28 shrink-0 animate-pulse rounded-[10px] bg-muted" />
      </div>

      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-4">
        <div className="h-24 animate-pulse rounded-[14px] border border-border/60 bg-card/80 p-4">
          <div className="h-3.5 w-20 rounded bg-muted" />
          <div className="mt-3 h-7 w-24 rounded-md bg-muted/80" />
        </div>
        <div className="h-24 animate-pulse rounded-[14px] border border-border/60 bg-card/80 p-4">
          <div className="h-3.5 w-24 rounded bg-muted" />
          <div className="mt-3 h-7 w-20 rounded-md bg-muted/80" />
        </div>
        <div className="hidden h-24 animate-pulse rounded-[14px] border border-border/60 bg-card/80 p-4 sm:block">
          <div className="h-3.5 w-20 rounded bg-muted" />
          <div className="mt-3 h-7 w-24 rounded-md bg-muted/80" />
        </div>
      </div>

      <div className="overflow-hidden rounded-[14px] border border-border/60 bg-card/80">
        {[0, 1, 2, 3].map((row) => (
          <div
            key={row}
            className="flex items-center justify-between gap-3 border-b border-border/50 px-4 py-3.5 last:border-b-0"
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <div className="size-10 shrink-0 animate-pulse rounded-[10px] bg-muted" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-40 max-w-[60%] animate-pulse rounded bg-muted" />
                <div className="h-3 w-28 max-w-[45%] animate-pulse rounded bg-muted/70" />
              </div>
            </div>
            <div className="h-6 w-16 shrink-0 animate-pulse rounded-[8px] bg-muted/80" />
          </div>
        ))}
      </div>
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function ShopErrorState({
  title = "Something went wrong",
  body = "Could not load right now. Check connection and retry.",
  onRetry,
}: {
  title?: string;
  body?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="shop-card mx-auto max-w-md p-7 text-center">
      <div className={cn("mx-auto grid size-14 place-items-center rounded-2xl", ICON_TONE_MAP.red)}>
        <AlertCircle className="size-6" />
      </div>
      <h2 className="mt-4 font-display text-xl font-extrabold text-foreground">{title}</h2>
      <span className="mt-1.5 block text-sm text-muted-foreground">{body}</span>
      {onRetry && (
        <div className="mt-5">
          <PrimaryButton onClick={onRetry}>Try again</PrimaryButton>
        </div>
      )}
    </div>
  );
}

export function ShopEmptySearchState({
  query,
  actionLabel = "Add it as a new item",
  actionDisabled = false,
  actionTitle,
  onAction,
}: {
  query: string;
  actionLabel?: string;
  actionDisabled?: boolean;
  actionTitle?: string;
  onAction?: () => void;
}) {
  return (
    <div className="shop-card mx-auto max-w-md p-7 text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
        <Search className="size-6" />
      </div>
      <h2 className="mt-4 font-display text-lg font-extrabold text-foreground">Nothing found</h2>
      {query && <span className="mt-1 block text-sm text-muted-foreground">"{query}"</span>}
      {onAction && (
        <div className="mt-5">
          <PrimaryButton
            variant="soft"
            disabled={actionDisabled}
            title={actionTitle}
            onClick={onAction}
          >
            {actionLabel}
          </PrimaryButton>
        </div>
      )}
    </div>
  );
}

export function ShopBannerToast({
  tone = "green",
  text,
}: {
  tone?: "green" | "blue";
  text: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2.5 rounded-[10px] px-4 py-3 text-sm font-bold shadow-xs",
        tone === "green"
          ? "bg-success/12 text-success dark:bg-success/20"
          : "bg-secondary text-secondary-foreground",
      )}
    >
      {tone === "green" ? (
        <Check className="size-4 shrink-0" />
      ) : (
        <Wifi className="size-4 shrink-0" />
      )}
      {text}
    </div>
  );
}

const PRIMARY_TABS = new Set(["/dashboard", "/products", "/stock", "/pos", "/money", "/more"]);

export function BusinessSwitcherControl({
  compactLabelOnMobile = false,
  align = "start",
  className,
}: {
  compactLabelOnMobile?: boolean;
  align?: "start" | "end";
  className?: string;
}) {
  const navigate = useNavigate();
  const { state, switchBusiness } = useShopStore();
  if (!state.businessId) return null;

  const businesses = state.businesses.length
    ? state.businesses
    : [
        {
          id: state.businessId,
          name: state.shopName || "My Shop",
          role: state.businessRole ?? "owner",
          logoUrl: state.businessLogoUrl,
          currencyCode: state.currencyCode,
          currency: state.currency,
          businessType: state.businessType,
        },
      ];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Switch business"
          title={state.shopName || "Switch business"}
          className={cn(
            "inline-flex size-10 min-w-0 shrink-0 items-center justify-center rounded-[10px] border-0 bg-transparent p-0 text-left text-foreground transition hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:h-11 sm:w-auto sm:max-w-[320px] sm:justify-start sm:gap-2.5 sm:border sm:border-border sm:bg-card sm:px-3 sm:shadow-[var(--shadow-card)] sm:hover:bg-muted/60 sm:hover:opacity-100",
            !compactLabelOnMobile && "sm:max-w-[320px]",
            className,
          )}
        >
          <ShopLogoBadge
            logoUrl={state.businessLogoUrl}
            name={state.shopName || "My Shop"}
            size="sm"
            className="sm:size-6"
          />
          <span className="hidden min-w-0 items-center gap-1.5 sm:flex">
            <span className="truncate text-sm font-extrabold text-foreground">
              {state.shopName || "My Shop"}
            </span>
          </span>
          <ChevronsUpDown className="hidden size-3.5 shrink-0 text-muted-foreground sm:block" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-64">
        <DropdownMenuLabel className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Your businesses
        </DropdownMenuLabel>
        {businesses.map((biz) => {
          const isCurrent = biz.id === state.businessId;
          return (
            <DropdownMenuItem
              key={biz.id}
              onClick={() => {
                if (!isCurrent) {
                  switchBusiness(biz.id);
                  toast.success(`Switched to ${biz.name}`);
                }
              }}
              className="gap-2.5 py-2"
            >
              <ShopLogoBadge logoUrl={biz.logoUrl} name={biz.name} size="xs" />
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-foreground">{biz.name}</span>
                <span className="block truncate text-xs font-medium capitalize text-muted-foreground">
                  {biz.role} · {biz.currencyCode}
                </span>
              </div>
              {isCurrent && <Check className="size-4 shrink-0 text-primary" />}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => navigate({ to: "/settings" as never })}
          className="gap-2 font-semibold text-foreground"
        >
          <Settings className="size-4 text-muted-foreground" />
          Settings
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => navigate({ to: "/setup", search: { new: "1" } as never })}
          className="gap-2 font-semibold text-primary"
        >
          <Plus className="size-4" />
          Create new business
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppNavShell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { state, t, formatPhp, signOut } = useShopStore();
  const { role: bizRole } = useBusiness();
  const effectiveRole = bizRole ?? state.businessRole;
  const isCashier = effectiveRole === "cashier";
  const sub = useSubscription();
  const workspaceReadOnly = isWorkspaceReadOnly({
    businessId: state.businessId,
    loading: sub.loading,
    hasActiveAccess: sub.hasActiveAccess,
    error: sub.error,
  });
  const onBillingRoute = isBillingRoutePath(pathname);
  const { theme, toggle: toggleTheme, simpleMode, sidebarMode, setSidebarMode } = useTheme();
  const { currentStaff, shiftSummary, busy: shiftBusy, toggleShift } = useStaffShiftToggle();
  const isRegularOnly = isRegularTimeClockOnly({
    workspaceRole: effectiveRole,
    staffRole: currentStaff?.role ?? state.activePosCashier?.role,
  });
  const isCompact = sidebarMode === "compact";

  useEffect(() => {
    if (!currentStaff) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (
        !isShiftToggleShortcutEvent({
          key: e.key,
          code: e.code,
          altKey: e.altKey,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          repeat: e.repeat,
          target: e.target instanceof HTMLElement ? e.target : null,
        })
      )
        return;
      e.preventDefault();
      void toggleShift();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [currentStaff, toggleShift]);

  function handleSlideSidebar() {
    setSidebarMode(isCompact ? "expanded" : "compact");
  }

  const isPrimaryTab = PRIMARY_TABS.has(pathname) || pathname === "/home" || pathname === "/sell";
  const cartCount = state.cart.reduce((s, c) => s + c.qty, 0);

  const allNavItems: {
    to: string;
    label: string;
    icon: typeof Home;
    active: boolean;
    isCenter?: boolean;
    essential?: boolean;
  }[] = [
    {
      to: "/dashboard",
      label: t.home,
      icon: Home,
      active: pathname === "/dashboard" || pathname === "/home",
      essential: true,
    },
    {
      to: "/stock",
      label: t.stock,
      icon: Package,
      active: pathname.startsWith("/products") || pathname.startsWith("/stock"),
      essential: true,
    },
    {
      to: "/pos",
      label: t.sell,
      icon: ShoppingCart,
      active: pathname === "/pos" || pathname === "/sell",
      isCenter: true,
      essential: true,
    },
    {
      to: "/money",
      label: t.money,
      icon: Wallet,
      active: pathname === "/money",
      essential: true,
    },
    {
      to: "/more",
      label: t.more,
      icon: LayoutGrid,
      active: pathname === "/more",
      essential: false,
    },
  ];

  const navItems = simpleMode
    ? allNavItems.filter((item) => item.essential || item.to === "/more")
    : allNavItems;

  const todayStr = new Date().toISOString().slice(0, 10);
  const todaySalesTotal = state.sales
    .filter((s) => s.status !== "Refunded" && s.createdAt.slice(0, 10) === todayStr)
    .reduce((sum, s) => sum + s.total, 0);

  const showExpandedInline = isCompact ? "hidden" : "inline";
  const showExpandedBlock = isCompact ? "hidden" : "block";
  const showCompactOnly = isCompact ? "block" : "hidden";

  function renderBottomTabItems() {
    return navItems.map((item) => {
      const Icon = item.icon;
      if (item.isCenter) {
        return (
          <Link
            key={item.to}
            to={item.to}
            className="flex flex-col items-center justify-end gap-0.5 pb-0.5"
          >
            <span
              className={cn(
                "relative -mt-5 grid size-[52px] place-items-center rounded-full border-4 border-card bg-primary text-primary-foreground shadow-[var(--shadow-fab)] transition-transform duration-150 active:scale-95",
                item.active && "ring-2 ring-primary/25",
              )}
            >
              <Icon className="size-5.5" />
              {!workspaceReadOnly && cartCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-gold px-1 text-[11px] font-extrabold text-gold-foreground tabular-nums">
                  {cartCount}
                </span>
              )}
            </span>
            <span
              className={cn(
                "text-[12px] font-bold tracking-tight",
                item.active ? "text-primary" : "text-muted-foreground",
              )}
            >
              {item.label}
            </span>
          </Link>
        );
      }
      return (
        <Link
          key={item.to}
          to={item.to}
          className="flex min-h-11 flex-col items-center justify-center gap-0.5 py-0.5 transition-colors duration-150"
        >
          <span
            className={cn(
              "grid h-7 w-13 place-items-center rounded-full transition-colors duration-150",
              item.active
                ? "bg-secondary text-primary dark:bg-primary/20 dark:text-blue-300"
                : "text-muted-foreground",
            )}
          >
            <Icon className="size-[19px]" />
          </span>
          <span
            className={cn(
              "text-[12px] font-bold tracking-tight",
              item.active ? "text-primary dark:text-blue-300" : "text-muted-foreground",
            )}
          >
            {item.label}
          </span>
        </Link>
      );
    });
  }

  if (isRegularOnly) {
    const staffLabel =
      currentStaff?.name || state.activePosCashier?.name || state.userName || "Staff";

    return (
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-background text-foreground">
        <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-[1080px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-8 lg:px-10">
            <Link
              to="/time-clock"
              className="flex min-w-0 items-center gap-2.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <ShopLogoBadge
                logoUrl={state.businessLogoUrl}
                name={state.shopName || "My Shop"}
                size="sm"
              />
              <span className="min-w-0">
                <span className="block truncate font-display text-sm font-extrabold text-foreground">
                  {state.shopName || "My Shop"}
                </span>
                <span className="block truncate text-xs font-medium text-muted-foreground">
                  {staffLabel} · Regular
                  {currentStaff ? (
                    <>
                      {" "}
                      ·{" "}
                      <span
                        className={cn(
                          "font-bold",
                          shiftSummary.isOnShift
                            ? "text-[#16A34A] dark:text-[#4ADE80]"
                            : "text-[#D97706] dark:text-amber-300",
                        )}
                      >
                        {shiftSummary.label}
                      </span>
                    </>
                  ) : null}
                </span>
              </span>
            </Link>

            <div className="flex shrink-0 items-center gap-2">
              {currentStaff && (
                <button
                  type="button"
                  disabled={shiftBusy || workspaceReadOnly}
                  aria-pressed={shiftSummary.isOnShift}
                  title={
                    workspaceReadOnly
                      ? SUBSCRIPTION_READ_ONLY_ERROR
                      : `${shiftSummary.label}${shiftSummary.startedAtLabel ? ` · In ${shiftSummary.startedAtLabel}` : ""} · Click or press Alt+T to ${shiftSummary.isOnShift ? "time out" : "time in"}`
                  }
                  onClick={() => void toggleShift()}
                  className={cn(
                    "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-bold whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50",
                    shiftSummary.isOnShift
                      ? "border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] hover:bg-[#16A34A]/15 dark:border-[#4ADE80]/30 dark:bg-[#16A34A]/15 dark:text-[#4ADE80]"
                      : "border-warning/35 bg-warning/10 text-warning hover:bg-warning/15",
                  )}
                >
                  <Clock className="size-3.5 shrink-0" />
                  <span>{shiftBusy ? "Saving..." : shiftSummary.label}</span>
                  <kbd className="hidden rounded border border-current/25 px-1 py-0.5 font-mono text-[10px] font-bold leading-none opacity-85 sm:inline">
                    Alt+T
                  </kbd>
                </button>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                aria-label="Toggle theme"
                className="grid size-9 place-items-center rounded-[10px] border border-border bg-background text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                {theme === "dark" ? (
                  <Sun className="size-4 text-gold" />
                ) : (
                  <Moon className="size-4" />
                )}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  void navigate({ to: "/auth/staff", replace: true });
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-border bg-background px-3 text-xs font-bold text-foreground whitespace-nowrap transition hover:bg-muted"
              >
                <LogOut className="size-3.5 text-muted-foreground" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </header>

        <div className="min-w-0">
          <OfflineTopStatusBar pathname={pathname} hideInstallHint />
          <main className="mx-auto w-full max-w-[1080px] min-w-0 px-5 pt-5 pb-10 sm:px-8 sm:pt-7 md:px-8 md:pt-7 lg:px-10 lg:py-8">
            {children}
          </main>
        </div>
      </div>
    );
  }

  if (isCashier) {
    const cashierNavItems: Array<{
      to: string;
      label: string;
      icon: typeof Home;
      active: boolean;
      badge?: number;
      shiftBadge?: { label: string; active: boolean };
    }> = [
      {
        to: "/cashier-home",
        label: "Cashier Home",
        icon: Home,
        active: pathname === "/cashier-home",
      },
      {
        to: "/pos",
        label: "POS",
        icon: ShoppingCart,
        active: pathname === "/pos",
        badge: !workspaceReadOnly && cartCount > 0 ? cartCount : 0,
      },
      {
        to: "/tables",
        label: "Tables",
        icon: UtensilsCrossed,
        active: pathname === "/tables",
      },
      {
        to: "/time-clock",
        label: "Time Clock",
        icon: Clock,
        active: pathname === "/time-clock",
        shiftBadge: currentStaff
          ? { label: shiftSummary.shortLabel, active: shiftSummary.isOnShift }
          : undefined,
      },
    ];

    const cashierLabel = state.activePosCashier?.name || state.userName || "Cashier";

    return (
      <div className="min-h-screen w-full max-w-full overflow-x-clip bg-background text-foreground">
        <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-8 lg:px-10">
            <Link
              to="/cashier-home"
              className="flex min-w-0 items-center gap-2.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <ShopLogoBadge
                logoUrl={state.businessLogoUrl}
                name={state.shopName || "My Shop"}
                size="sm"
              />
              <span className="min-w-0">
                <span className="block truncate font-display text-sm font-extrabold text-foreground">
                  {state.shopName || "My Shop"}
                </span>
                <span className="block truncate text-xs font-medium text-muted-foreground">
                  {cashierLabel} · Cashier
                  {currentStaff ? (
                    <>
                      {" "}
                      ·{" "}
                      <span
                        className={cn(
                          "font-bold",
                          shiftSummary.isOnShift
                            ? "text-[#16A34A] dark:text-[#4ADE80]"
                            : "text-[#D97706] dark:text-amber-300",
                        )}
                      >
                        {shiftSummary.label}
                      </span>
                    </>
                  ) : null}
                </span>
              </span>
            </Link>

            <nav
              aria-label="Cashier navigation"
              className="no-scrollbar order-3 flex w-full items-center gap-1 overflow-x-auto border-t border-border/60 pt-2 md:order-2 md:w-auto md:border-t-0 md:pt-0"
            >
              {cashierNavItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cn(
                      "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold whitespace-nowrap transition-colors",
                      item.active
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span>{item.label}</span>
                    {item.badge ? (
                      <span
                        className={cn(
                          "ml-0.5 grid min-w-4 place-items-center rounded px-1 text-[10px] font-extrabold tabular-nums",
                          item.active
                            ? "bg-white/20 text-white"
                            : "bg-primary/12 text-primary dark:text-blue-300",
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                    {item.shiftBadge ? (
                      <span
                        className={cn(
                          "ml-0.5 rounded px-1.5 py-0.5 text-xs font-extrabold leading-none",
                          item.active
                            ? "bg-white/20 text-white"
                            : item.shiftBadge.active
                              ? "bg-[#16A34A]/12 text-[#15803D] dark:bg-[#16A34A]/20 dark:text-[#4ADE80]"
                              : "bg-warning/15 text-warning",
                        )}
                      >
                        {item.shiftBadge.label}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            <div className="order-2 flex shrink-0 items-center gap-2 md:order-3">
              {currentStaff && (
                <button
                  type="button"
                  disabled={shiftBusy || workspaceReadOnly}
                  aria-pressed={shiftSummary.isOnShift}
                  title={
                    workspaceReadOnly
                      ? SUBSCRIPTION_READ_ONLY_ERROR
                      : `${shiftSummary.label}${shiftSummary.startedAtLabel ? ` · In ${shiftSummary.startedAtLabel}` : ""} · Click or press Alt+T to ${shiftSummary.isOnShift ? "time out" : "time in"}`
                  }
                  onClick={() => void toggleShift()}
                  className={cn(
                    "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-[10px] border px-2.5 text-xs font-bold whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-50",
                    shiftSummary.isOnShift
                      ? "border-[#16A34A]/35 bg-[#16A34A]/10 text-[#15803D] hover:bg-[#16A34A]/15 dark:border-[#4ADE80]/30 dark:bg-[#16A34A]/15 dark:text-[#4ADE80]"
                      : "border-warning/35 bg-warning/10 text-warning hover:bg-warning/15",
                  )}
                >
                  <Clock className="size-3.5 shrink-0" />
                  <span>{shiftBusy ? "Saving..." : shiftSummary.label}</span>
                  <kbd className="hidden rounded border border-current/25 px-1 py-0.5 font-mono text-[10px] font-bold leading-none opacity-85 sm:inline">
                    Alt+T
                  </kbd>
                </button>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                aria-label="Toggle theme"
                className="grid size-9 place-items-center rounded-[10px] border border-border bg-background text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                {theme === "dark" ? (
                  <Sun className="size-4 text-gold" />
                ) : (
                  <Moon className="size-4" />
                )}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  void navigate({ to: "/auth/staff", replace: true });
                }}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[10px] border border-border bg-background px-3 text-xs font-bold text-foreground whitespace-nowrap transition hover:bg-muted"
              >
                <LogOut className="size-3.5 text-muted-foreground" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </header>

        <div className="min-w-0">
          <OfflineTopStatusBar pathname={pathname} />
          {workspaceReadOnly && (
            <div
              className={cn(
                "mx-auto w-full px-5 pt-4 sm:px-8 md:px-8 lg:px-10",
                pathname === "/pos" ? "max-w-[1240px]" : "max-w-[1080px]",
              )}
            >
              <ExpiredSubscriptionBanner />
            </div>
          )}

          <main
            className={cn(
              "mx-auto w-full min-w-0 px-5 pt-5 pb-10 sm:px-8 sm:pt-7 md:px-8 md:pt-7 lg:px-10 lg:py-8",
              pathname === "/pos" ? "max-w-[1240px]" : "max-w-[1080px]",
            )}
          >
            {children}
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-background text-foreground lg:flex">
      {/* Desktop-Only Slideable Navy Sidebar (>= 1024px): Compact Icon Rail (76px) <-> Full Sidebar (240px) */}
      <aside
        className={cn(
          "relative hidden transition-[width,padding] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-screen lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-white/10 lg:bg-navy lg:text-white",
          isCompact
            ? "lg:w-[76px] lg:items-center lg:px-2.5 lg:py-5"
            : "lg:w-[240px] lg:items-stretch lg:px-4 lg:py-6",
        )}
      >
        <button
          type="button"
          onClick={handleSlideSidebar}
          title="Slide sidebar"
          aria-label="Slide sidebar"
          className="absolute -right-3.5 top-7 z-40 hidden size-7 cursor-pointer place-items-center rounded-full border border-border bg-card text-foreground shadow-sm transition hover:scale-105 hover:bg-muted lg:grid"
        >
          <ChevronLeft
            className={cn(
              "size-3.5 transition-transform duration-300",
              isCompact ? "rotate-180" : "rotate-0",
            )}
          />
        </button>

        <div
          className={cn(
            "flex w-full flex-col space-y-5 overflow-x-hidden",
            isCompact ? "items-center" : "items-stretch",
          )}
        >
          <div
            className={cn(
              "flex w-full items-center gap-2",
              isCompact ? "justify-center" : "justify-between px-2",
            )}
          >
            <Link
              to="/dashboard"
              title={state.shopName || "Daraven"}
              className="flex min-w-0 items-center gap-2.5"
            >
              <span className={showCompactOnly}>
                <BrandMark inverse className="size-8" />
              </span>
              <span className={cn("min-w-0", showExpandedBlock)}>
                <BrandIdentity inverse />
              </span>
            </Link>
          </div>

          <nav className="w-full space-y-1" aria-label="Main navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  title={item.label}
                  aria-label={item.label}
                  className={cn(
                    "relative flex h-[44px] items-center rounded-[10px] text-[14px] font-bold transition",
                    isCompact ? "justify-center" : "justify-between px-3.5",
                    item.active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-white/75 hover:bg-white/10 hover:text-white",
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="size-5 shrink-0" />
                    <span className={cn("whitespace-nowrap", showExpandedInline)}>
                      {item.label}
                    </span>
                  </span>
                  {!workspaceReadOnly && item.isCenter && cartCount > 0 && (
                    <>
                      <span
                        className={cn(
                          "absolute right-1.5 top-1.5 grid min-w-4.5 place-items-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground tabular-nums",
                          showCompactOnly,
                        )}
                      >
                        {cartCount}
                      </span>
                      <span
                        className={cn(
                          "rounded-md bg-white/15 px-2 py-0.5 text-xs font-bold text-white tabular-nums",
                          showExpandedInline,
                        )}
                      >
                        {cartCount}
                      </span>
                    </>
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Trial / Plan card */}
          <div
            className={cn(
              "rounded-[12px] border border-white/10 bg-white/8 p-3.5",
              showExpandedBlock,
            )}
          >
            <span className="block text-xs font-extrabold text-gold">
              {workspaceReadOnly
                ? "Subscription expired"
                : state.planSlug === "all_access_trial"
                  ? "All-Access trial"
                  : state.planSlug === "inactive"
                    ? "All-Access"
                    : "All-Access active"}
            </span>
            <span className="mt-0.5 block text-xs text-white/80">
              {workspaceReadOnly
                ? "View-only access"
                : state.planSlug === "all_access_trial"
                  ? `${state.trialDaysLeft} days left`
                  : state.planSlug === "inactive"
                    ? "Activate for $20/mo"
                    : `Today · ${formatPhp(todaySalesTotal)}`}
            </span>
            <div className="mt-2.5 flex items-center justify-between text-xs font-extrabold">
              <Link to="/billing" className="text-white hover:underline">
                {workspaceReadOnly || state.planSlug === "inactive" ? "Renew plan" : "Manage plan"}
              </Link>
              <Link to="/reports" className="text-white/80 hover:text-white">
                Reports
              </Link>
            </div>
          </div>
        </div>

        {/* Compact footer toggles */}
        <div
          className={cn(
            "flex w-full flex-col gap-1.5 overflow-x-hidden border-t border-white/10",
            isCompact ? "items-center pt-3" : "items-stretch pt-4",
          )}
        >
          <SidebarConnectivityControl isCompact={isCompact} />
          {currentStaff && (
            <button
              type="button"
              disabled={shiftBusy || workspaceReadOnly}
              onClick={() => void toggleShift()}
              title={
                workspaceReadOnly
                  ? SUBSCRIPTION_READ_ONLY_ERROR
                  : `${shiftSummary.label}${shiftSummary.startedAtLabel ? ` · In ${shiftSummary.startedAtLabel}` : ""} · Click or press Alt+T to ${shiftSummary.isOnShift ? "time out" : "time in"}`
              }
              aria-label={`${shiftSummary.label} (Alt+T)`}
              aria-pressed={shiftSummary.isOnShift}
              className={cn(
                "cursor-pointer transition disabled:cursor-not-allowed disabled:opacity-50",
                isCompact
                  ? "grid size-10 place-items-center rounded-xl"
                  : "flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold",
                shiftSummary.isOnShift
                  ? "bg-[#16A34A]/20 text-[#86EFAC] hover:bg-[#16A34A]/30"
                  : "text-white/80 hover:bg-white/10 hover:text-white",
              )}
            >
              <span className="flex items-center gap-2.5">
                <Clock className="size-4 shrink-0" />
                <span className={cn("whitespace-nowrap", showExpandedInline)}>
                  {shiftBusy ? "Saving..." : shiftSummary.label}
                </span>
              </span>
              <kbd
                className={cn(
                  "rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs font-bold text-white/85",
                  showExpandedInline,
                )}
              >
                Alt+T
              </kbd>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            aria-label="Toggle theme"
            className={cn(
              "text-white/80 hover:bg-white/10 hover:text-white",
              isCompact
                ? "grid size-10 place-items-center rounded-xl"
                : "flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold",
            )}
          >
            <span className="flex items-center gap-2.5">
              {theme === "dark" ? (
                <Sun className="size-4 shrink-0 text-gold" />
              ) : (
                <Moon className="size-4 shrink-0" />
              )}
              <span className={cn("whitespace-nowrap", showExpandedInline)}>
                {theme === "dark" ? "Light mode" : "Dark mode"}
              </span>
            </span>
            <span
              className={cn(
                "rounded-md bg-white/10 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-white/80",
                showExpandedInline,
              )}
            >
              {theme}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Centered Content Canvas with generous outer viewport margins */}
      <div className="min-w-0 flex-1">
        <OfflineTopStatusBar pathname={pathname} />
        {workspaceReadOnly && !onBillingRoute && (
          <div
            className={cn(
              "mx-auto w-full px-5 pt-4 sm:px-8 md:px-8 lg:px-10",
              pathname === "/pos" || pathname === "/sell" ? "max-w-[1240px]" : "max-w-[1080px]",
            )}
          >
            <ExpiredSubscriptionBanner />
          </div>
        )}

        <main
          className={cn(
            "mx-auto w-full min-w-0 px-5 pt-5 sm:px-8 sm:pt-7 md:px-8 md:pt-7 lg:px-10 lg:py-8",
            pathname === "/pos" || pathname === "/sell" ? "max-w-[1240px]" : "max-w-[1080px]",
            isPrimaryTab ? "pb-28 lg:pb-12" : "pb-24 lg:pb-12",
          )}
        >
          {children}
        </main>
      </div>

      {/* Mobile & Tablet Bottom 5-Tab Navigation (< 1024px) */}
      {isPrimaryTab && (
        <nav
          aria-label="Mobile and tablet tabs"
          className="fixed inset-x-0 bottom-0 z-40 rounded-t-[20px] border-t border-border/70 bg-card/95 px-2 pb-[max(0.3rem,env(safe-area-inset-bottom))] pt-1 shadow-[0_-4px_24px_rgba(15,23,42,0.08)] backdrop-blur-xl dark:shadow-[0_-4px_24px_rgba(2,6,23,0.45)] lg:hidden"
        >
          <div className="mx-auto grid max-w-md grid-cols-5 items-end md:max-w-lg">
            {renderBottomTabItems()}
          </div>
        </nav>
      )}
    </div>
  );
}
