import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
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
  Menu,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { BrandIdentity, BrandMark } from "@/components/brand-logo";
import { useImageSrc } from "@/components/image-upload";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useShopStore } from "@/lib/shop-store";

export type BadgeTone = "green" | "amber" | "red" | "blue" | "slate" | "navy";

const TONE_MAP: Record<BadgeTone, string> = {
  green: "bg-[#DFF5EC] text-[#07684E] dark:bg-[#0F3A33] dark:text-[#5EE0B5]",
  amber: "bg-[#FFF4DA] text-[#9A5A00] dark:bg-[#3A2C10] dark:text-[#F0B456]",
  red: "bg-[#FDE8EA] text-[#C73440] dark:bg-[#3F1B22] dark:text-[#FF8089]",
  blue: "bg-[#EEF0FC] text-[#3446D4] dark:bg-[#202B55] dark:text-[#A3B3FF]",
  slate: "bg-muted text-muted-foreground",
  navy: "bg-[#181A20] text-white dark:bg-primary dark:text-primary-foreground",
};

const ICON_TONE_MAP: Record<
  "blue" | "amber" | "green" | "pink" | "violet" | "red" | "slate",
  string
> = {
  blue: "bg-[#EEF0FC] text-[#3446D4] dark:bg-[#202B55] dark:text-[#A3B3FF]",
  amber: "bg-[#FFF4DA] text-[#9A5A00] dark:bg-[#3A2C10] dark:text-[#F0B456]",
  green: "bg-[#DFF5EC] text-[#07684E] dark:bg-[#0F3A33] dark:text-[#5EE0B5]",
  pink: "bg-[#FDE8F3] text-[#B5286B] dark:bg-[#3A172C] dark:text-[#F48BB9]",
  violet: "bg-[#EFEAFF] text-[#5B35D5] dark:bg-[#261D4A] dark:text-[#B49EFF]",
  red: "bg-[#FDE8EA] text-[#C73440] dark:bg-[#3F1B22] dark:text-[#FF8089]",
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
        "inline-flex max-w-full shrink-0 items-center gap-1 break-words rounded-[13px] px-2.5 py-1 text-[12px] font-bold leading-tight tabular-nums",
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
  className,
}: {
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary px-3.5 text-[13px] font-bold text-primary-foreground shadow-[0_8px_20px_-6px_rgba(42,87,245,0.42)] hover:opacity-95 sm:px-4 sm:text-sm",
        className,
      )}
    >
      <Plus className="size-4 shrink-0 stroke-[2.4]" />
      <span>{label}</span>
    </button>
  );
}

export function BackHeader({
  title,
  subtitle,
  backTo,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  backTo?: string;
  onBack?: () => void;
  right?: ReactNode;
}) {
  const navigate = useNavigate();

  function handleBack() {
    if (onBack) {
      onBack();
      return;
    }
    if (backTo) {
      navigate({ to: backTo as never });
      return;
    }
    if (window.history.length > 1) {
      window.history.back();
    } else {
      navigate({ to: "/dashboard" });
    }
  }

  return (
    <header className="mb-4 min-w-0 max-w-full space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex min-w-[min(100%,9.5rem)] flex-1 items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-card text-foreground shadow-[var(--shadow-card)] ring-1 ring-border/80 hover:bg-muted/60"
          >
            <ChevronLeft className="size-5 stroke-[2.2]" />
          </button>
          <h1 className="shop-title-fluid min-w-0 flex-1 font-display font-extrabold leading-tight tracking-tight text-foreground">
            {title}
          </h1>
        </div>
        {right && (
          <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
            {right}
          </div>
        )}
      </div>
      {subtitle && <p className="shop-body-fluid max-w-2xl text-muted-foreground">{subtitle}</p>}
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
        "flex h-12 w-full min-w-0 items-center gap-3 rounded-full border border-border/90 bg-card px-4 shadow-[var(--shadow-card)] transition-colors focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20",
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
              "inline-flex min-h-10 max-w-full shrink-0 cursor-pointer items-center rounded-full px-4 py-1.5 text-[13px] font-semibold transition sm:text-sm",
              singleRow && "whitespace-nowrap",
              active
                ? "bg-pill-active text-pill-active-foreground shadow-[0_6px_16px_-6px_rgba(24,26,32,0.35)]"
                : "border border-border bg-card text-foreground/75 hover:border-foreground/25 hover:text-foreground",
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
        "max-w-full min-w-0 overflow-hidden rounded-[20px] bg-card text-card-foreground shadow-[var(--shadow-card)] ring-1 ring-border/80",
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
        rounded === "full" ? "rounded-full" : "rounded-[14px]",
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
    xs: "size-7 rounded-[9px] text-[10px]",
    sm: "size-9 rounded-[11px] text-xs",
    md: "size-11 rounded-[14px] text-sm",
    lg: "size-14 rounded-[18px] text-base",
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
  showChevron = false,
  className,
}: {
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  onClick?: () => void;
  showChevron?: boolean;
  className?: string;
}) {
  const Wrapper = onClick ? "button" : "div";
  return (
    <Wrapper
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "flex w-full min-w-0 max-w-full items-center justify-between gap-3 border-b border-divider px-4 py-3.5 text-left last:border-b-0 sm:px-5",
        onClick && "hover:bg-muted/50 active:bg-muted",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-3.5">
        {leading}
        <div className="min-w-0 flex-1">
          <p className="break-words text-[15px] font-bold leading-snug text-foreground">{title}</p>
          {subtitle && (
            <p className="mt-0.5 break-words text-[13px] font-medium leading-snug text-muted-foreground">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      <div className="flex max-w-[46%] shrink-0 items-center justify-end gap-2 text-right">
        {trailing}
        {showChevron && <ChevronRight className="size-4.5 shrink-0 text-muted-foreground" />}
      </div>
    </Wrapper>
  );
}

/** Mobile-only floating thumb pill; on tablet & desktop actions live cleanly inside headers/cards */
export function FabPill({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shop-fab fixed bottom-24 right-5 z-30 inline-flex h-12 items-center gap-2 whitespace-nowrap rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground hover:opacity-95 md:hidden"
    >
      <Plus className="size-4 stroke-[2.5]" />
      <span>{label}</span>
    </button>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = "button",
  disabled,
  variant = "primary",
  inline = false,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
  variant?: "primary" | "navy" | "white" | "soft" | "danger";
  inline?: boolean;
  className?: string;
}) {
  const variants = {
    primary:
      "bg-primary text-primary-foreground shadow-[0_10px_24px_-8px_rgba(52,70,212,0.45)] hover:opacity-95",
    navy: "bg-[#181A20] text-white shadow-[0_10px_24px_-10px_rgba(24,26,32,0.4)] hover:bg-[#252832] dark:bg-primary dark:text-primary-foreground",
    white: "border border-border bg-card text-foreground hover:bg-muted/60",
    soft: "bg-secondary text-primary hover:bg-accent dark:text-secondary-foreground",
    danger:
      "bg-destructive text-destructive-foreground shadow-[0_10px_24px_-8px_rgba(199,52,64,0.4)] hover:opacity-95",
  };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-12 max-w-full cursor-pointer items-center justify-center gap-2 rounded-2xl px-6 py-2.5 text-center font-display text-[15px] font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-50",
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
      className="rounded-2xl bg-white p-2 ring-1 ring-border"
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
          fill="#08122F"
        />
      ))}
    </svg>
  );
}

/** L2 Manager approval PIN keypad sheet */
export function ManagerPinModal({
  open,
  reason = "Enter your manager approval PIN to continue.",
  onClose,
  onApproved,
  onVerifyPin,
}: {
  open: boolean;
  reason?: string;
  onClose: () => void;
  onApproved: (pin: string) => void;
  onVerifyPin?: (pin: string) => Promise<boolean> | boolean;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [checking, setChecking] = useState(false);

  if (!open) return null;

  async function pushDigit(d: string) {
    if (checking) return;
    setError("");
    const next = `${pin}${d}`.slice(0, 4);
    setPin(next);
    if (next.length === 4) {
      setChecking(true);
      try {
        const ok = onVerifyPin ? await onVerifyPin(next) : true;
        if (ok) {
          setPin("");
          onApproved(next);
        } else {
          setError("Invalid manager PIN.");
          setPin("");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not verify PIN.");
        setPin("");
      } finally {
        setChecking(false);
      }
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#08122F]/60 p-5 backdrop-blur-xs sm:items-center sm:p-6">
      <div className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-[28px] bg-card p-6 text-card-foreground shadow-2xl ring-1 ring-border">
        <div className="text-center">
          <p className="font-display text-xl font-extrabold text-foreground">Manager approval</p>
          <p className="mt-1 text-sm text-muted-foreground">{reason}</p>
          <div className="mt-5 flex justify-center gap-3">
            {[0, 1, 2, 3].map((idx) => (
              <span
                key={idx}
                className={cn(
                  "size-4 rounded-full border-2 transition",
                  idx < pin.length ? "border-primary bg-primary" : "border-border bg-card",
                )}
              />
            ))}
          </div>
          {error ? (
            <p className="mt-2 text-xs font-semibold text-destructive">{error}</p>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">
              {checking ? "Verifying PIN..." : "Enter 4-digit manager PIN"}
            </p>
          )}
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => pushDigit(d)}
              className="grid h-13 place-items-center rounded-2xl bg-muted font-display text-lg font-extrabold text-foreground hover:bg-secondary"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            className="grid h-13 place-items-center rounded-2xl text-sm font-bold text-muted-foreground hover:bg-muted"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => pushDigit("0")}
            className="grid h-13 place-items-center rounded-2xl bg-muted font-display text-lg font-extrabold text-foreground hover:bg-secondary"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => setPin((p) => p.slice(0, -1))}
            aria-label="Delete digit"
            className="grid h-13 place-items-center rounded-2xl bg-muted text-muted-foreground hover:bg-secondary"
          >
            <Delete className="size-5" />
          </button>
        </div>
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#08122F]/60 p-4 backdrop-blur-xs">
      <div className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-[28px] bg-card p-7 text-center text-card-foreground shadow-2xl ring-1 ring-border">
        <div className={cn("mx-auto grid size-16 place-items-center rounded-3xl", copy.tone)}>
          <Icon className="size-8" />
        </div>
        <h2 className="mt-5 font-display text-2xl font-extrabold text-foreground">{copy.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{copy.body}</p>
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
    <div className="flex min-h-[55vh] flex-col items-center justify-center gap-4 text-center">
      <div className="grid size-14 animate-spin place-items-center rounded-full border-4 border-secondary border-t-primary" />
      <p className="font-display text-base font-bold text-foreground">{label}</p>
    </div>
  );
}

export function ShopErrorState({
  title = "Something went wrong",
  body = "We could not load this right now. Check your connection and try again.",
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
      <p className="mt-1.5 text-sm text-muted-foreground">{body}</p>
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
  onAction,
}: {
  query: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="shop-card mx-auto max-w-md p-7 text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
        <Search className="size-6" />
      </div>
      <h2 className="mt-4 font-display text-lg font-extrabold text-foreground">Nothing found</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {query ? `No match for "${query}".` : "Try a different search word."}
      </p>
      {onAction && (
        <div className="mt-5">
          <PrimaryButton variant="soft" onClick={onAction}>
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
        "flex items-center gap-2.5 rounded-[16px] px-4 py-3 text-sm font-bold shadow-sm",
        tone === "green"
          ? "bg-[#DFF5EC] text-[#07684E] dark:bg-[#0F3A33] dark:text-[#5EE0B5]"
          : "bg-[#E8EEFF] text-[#2A57F5] dark:bg-[#1B2A5E] dark:text-[#8EA8FF]",
      )}
    >
      {tone === "green" ? (
        <Check className="size-4 shrink-0" />
      ) : (
        <Wifi className="size-4 shrink-0" />
      )}
      <span>{text}</span>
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
          className={cn(
            "inline-flex h-11 min-w-0 max-w-full shrink-0 items-center gap-2.5 rounded-2xl bg-card px-2.5 text-left text-foreground shadow-sm ring-1 ring-border transition hover:bg-muted/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:px-3",
            !compactLabelOnMobile && "max-w-[62vw] sm:max-w-[320px]",
            className,
          )}
        >
          <ShopLogoBadge
            logoUrl={state.businessLogoUrl}
            name={state.shopName || "My Shop"}
            size="xs"
          />
          <span
            className={cn(
              "min-w-0 items-center gap-1.5",
              compactLabelOnMobile ? "hidden sm:flex" : "flex",
            )}
          >
            <span className="truncate text-[13px] font-extrabold text-foreground sm:text-sm">
              {state.shopName || "My Shop"}
            </span>
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-64">
        <DropdownMenuLabel className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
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
                <p className="truncate text-sm font-bold text-foreground">{biz.name}</p>
                <p className="truncate text-[11px] font-medium capitalize text-muted-foreground">
                  {biz.role} · {biz.currencyCode}
                </p>
              </div>
              {isCurrent && <Check className="size-4 shrink-0 text-primary" />}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => navigate({ to: "/setup", search: { new: "1" } as never })}
          className="gap-2 font-semibold text-primary"
        >
          <Plus className="size-4" />
          <span>Create new business</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppNavShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { state, t, formatPhp } = useShopStore();
  const { theme, toggle: toggleTheme, simpleMode, sidebarMode, setSidebarMode } = useTheme();
  const isCompact = sidebarMode === "compact";
  const [tabletMenuOpen, setTabletMenuOpen] = useState(false);

  useEffect(() => {
    setTabletMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!tabletMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTabletMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tabletMenuOpen]);

  function handleSlideSidebar() {
    setSidebarMode(isCompact ? "expanded" : "compact");
  }

  const isPrimaryTab = PRIMARY_TABS.has(pathname) || pathname === "/home" || pathname === "/sell";
  const cartCount = state.cart.reduce((s, c) => s + c.qty, 0);
  const unreadCount = state.notifications.filter((n) => n.unread).length;
  const offlineCount = state.sales.filter((s) => s.queuedOffline).length;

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

  const isHomeRoute = pathname === "/dashboard" || pathname === "/home";

  const showExpandedInline = isCompact ? "hidden" : "inline";
  const showExpandedBlock = isCompact ? "hidden" : "block";
  const showExpandedFlex = isCompact ? "hidden" : "flex";
  const showCompactOnly = isCompact ? "block" : "hidden";

  function renderBottomTabItems(onNavigate?: () => void, focusable = true) {
    return navItems.map((item) => {
      const Icon = item.icon;
      const tabIndex = focusable ? undefined : -1;
      if (item.isCenter) {
        return (
          <Link
            key={item.to}
            to={item.to}
            tabIndex={tabIndex}
            onClick={onNavigate}
            className="flex flex-col items-center justify-end gap-1 pb-1"
          >
            <span className="relative -mt-6 grid size-14 place-items-center rounded-full border-4 border-card bg-primary text-primary-foreground shadow-[0_10px_24px_-6px_rgba(42,87,245,0.55)]">
              <Icon className="size-6" />
              {cartCount > 0 && (
                <span className="absolute -right-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-[#E3B055] px-1 text-[11px] font-extrabold text-[#08122F] tabular-nums">
                  {cartCount}
                </span>
              )}
            </span>
            <span
              className={cn(
                "text-xs font-bold",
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
          tabIndex={tabIndex}
          onClick={onNavigate}
          className="flex min-h-12 flex-col items-center justify-center gap-1 py-1"
        >
          <span
            className={cn(
              "grid h-8 w-12 place-items-center rounded-full transition",
              item.active
                ? "bg-secondary text-primary dark:text-secondary-foreground"
                : "text-muted-foreground",
            )}
          >
            <Icon className="size-5" />
          </span>
          <span
            className={cn(
              "text-xs font-bold",
              item.active ? "text-primary" : "text-muted-foreground",
            )}
          >
            {item.label}
          </span>
        </Link>
      );
    });
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-background text-foreground lg:flex">
      {/* Desktop-Only Slideable Navy Sidebar (>= 1024px): Compact Icon Rail (76px) <-> Full Sidebar (240px) */}
      <aside
        className={cn(
          "relative hidden transition-[width,padding] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-screen lg:shrink-0 lg:flex-col lg:justify-between lg:border-r lg:border-white/10 lg:bg-[#08122F] lg:text-white",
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
            {!isHomeRoute && (
              <div className={cn("items-center gap-1", showExpandedFlex)}>
                <Link
                  to={"/search" as never}
                  className="grid size-8 place-items-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20 hover:text-white"
                  aria-label="Search everything"
                  title="Search everything"
                >
                  <Search className="size-4" />
                </Link>
                <Link
                  to="/notifications"
                  className="relative grid size-8 place-items-center rounded-xl bg-white/10 text-white/80 hover:bg-white/20 hover:text-white"
                  aria-label="Notifications"
                  title="Notifications"
                >
                  <Bell className="size-4" />
                  {unreadCount > 0 && (
                    <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-[#C73440]" />
                  )}
                </Link>
              </div>
            )}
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
                    "relative flex h-[46px] items-center rounded-[14px] text-[15px] font-bold transition",
                    isCompact ? "justify-center" : "justify-between px-3.5",
                    item.active
                      ? "bg-white/15 text-white"
                      : "text-white/75 hover:bg-white/10 hover:text-white",
                  )}
                >
                  <span className="flex items-center gap-3">
                    <Icon className="size-5 shrink-0" />
                    <span className={cn("whitespace-nowrap", showExpandedInline)}>
                      {item.label}
                    </span>
                  </span>
                  {item.isCenter && cartCount > 0 && (
                    <>
                      <span
                        className={cn(
                          "absolute right-1.5 top-1.5 grid min-w-4.5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground tabular-nums",
                          showCompactOnly,
                        )}
                      >
                        {cartCount}
                      </span>
                      <span
                        className={cn(
                          "rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-primary-foreground tabular-nums",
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

          {/* Gold-accented Trial / Plan card */}
          <div className={cn("rounded-[16px] bg-[#E3B055]/15 p-3.5", showExpandedBlock)}>
            <p className="text-[13px] font-extrabold text-[#E3B055]">
              {state.planSlug === "all_access_trial"
                ? "All-Access trial"
                : state.planSlug === "inactive"
                  ? "All-Access"
                  : "All-Access active"}
            </p>
            <p className="mt-0.5 text-xs text-white/80">
              {state.planSlug === "all_access_trial"
                ? `${state.trialDaysLeft} days left`
                : state.planSlug === "inactive"
                  ? "Activate for $20/mo"
                  : `Today · ${formatPhp(todaySalesTotal)}`}
            </p>
            <div className="mt-2.5 flex items-center justify-between text-xs font-extrabold">
              <Link to="/billing" className="text-white hover:underline">
                {state.planSlug === "inactive" ? "Activate" : "Manage plan"}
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
                <Sun className="size-4 shrink-0 text-[#E3B055]" />
              ) : (
                <Moon className="size-4 shrink-0" />
              )}
              <span className={cn("whitespace-nowrap", showExpandedInline)}>
                {theme === "dark" ? "Light mode" : "Dark mode"}
              </span>
            </span>
            <span
              className={cn(
                "rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white/80",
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
        {/* Tablet-Only Compact Top Header Bar (768px - 1023px) */}
        <header className="sticky top-0 z-40 hidden h-14 items-center justify-between gap-4 border-b border-border bg-card/95 px-6 backdrop-blur-md md:flex lg:hidden">
          <Link
            to="/dashboard"
            title={state.shopName || "Daraven"}
            className="flex min-w-0 shrink-0 items-center"
          >
            <BrandIdentity />
          </Link>
          <div className="flex shrink-0 items-center gap-1.5">
            <Link
              to={"/search" as never}
              aria-label="Search everything"
              title="Search everything"
              className="grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <Search className="size-4" />
            </Link>
            <Link
              to="/notifications"
              aria-label="Notifications"
              title="Notifications"
              className="relative grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <Bell className="size-4" />
              {unreadCount > 0 && (
                <span className="absolute right-2 top-2 size-2 rounded-full bg-[#C73440]" />
              )}
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              aria-label="Toggle theme"
              className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              {theme === "dark" ? (
                <Sun className="size-4 text-[#E3B055]" />
              ) : (
                <Moon className="size-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setTabletMenuOpen((prev) => !prev)}
              aria-expanded={tabletMenuOpen}
              aria-controls="tablet-bottom-tabs"
              aria-label={tabletMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              className={cn(
                "ml-1 inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 text-[13px] font-bold transition",
                tabletMenuOpen
                  ? "border-[#181A20] bg-[#181A20] text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
                  : "border-border bg-background text-foreground hover:bg-muted",
              )}
            >
              {tabletMenuOpen ? (
                <X className="size-4 shrink-0" />
              ) : (
                <Menu className="size-4 shrink-0" />
              )}
              <span>{tabletMenuOpen ? "Close" : "Menu"}</span>
            </button>
          </div>
        </header>

        {offlineCount > 0 && pathname !== "/offline-queue" && (
          <div className="mx-auto w-full max-w-[1040px] px-5 pt-4 sm:px-8 md:px-10">
            <Link
              to="/offline-queue"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#FFF4DA] px-4 py-2.5 text-sm font-bold text-[#9A5A00] dark:bg-[#3A2C10] dark:text-[#F0B456]"
            >
              <span>
                {offlineCount} sale{offlineCount > 1 ? "s" : ""} waiting to send
              </span>
              <span className="underline">Review</span>
            </Link>
          </div>
        )}

        <main
          className={cn(
            "mx-auto w-full min-w-0 px-5 pt-5 sm:px-8 sm:pt-7 md:px-8 md:py-7 lg:px-10 lg:py-8",
            pathname === "/pos" || pathname === "/sell" ? "max-w-[1240px]" : "max-w-[1080px]",
            isPrimaryTab ? "pb-28 md:pb-12" : "pb-24 md:pb-12",
          )}
        >
          {children}
        </main>
      </div>

      {/* Tablet Dismiss Backdrop & Toggleable Bottom 5-Tab Navigation (768px - 1023px) */}
      {tabletMenuOpen && (
        <div
          aria-hidden="true"
          onClick={() => setTabletMenuOpen(false)}
          className="fixed inset-0 z-30 hidden bg-black/25 backdrop-blur-[1px] md:block lg:hidden"
        />
      )}

      <nav
        id="tablet-bottom-tabs"
        aria-label="Tablet tabs"
        aria-hidden={!tabletMenuOpen}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 hidden border-t border-border bg-card/95 px-4 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2 shadow-[0_-12px_32px_-8px_rgba(8,18,47,0.18)] backdrop-blur-md transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none md:block lg:hidden",
          tabletMenuOpen
            ? "translate-y-0 opacity-100"
            : "pointer-events-none translate-y-[calc(100%+2rem)] opacity-0",
        )}
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 items-end">
          {renderBottomTabItems(() => setTabletMenuOpen(false), tabletMenuOpen)}
        </div>
      </nav>

      {/* Mobile-Only Bottom 5-Tab Navigation (< 768px) */}
      {isPrimaryTab && (
        <nav
          aria-label="Mobile tabs"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md md:hidden"
        >
          <div className="mx-auto grid max-w-md grid-cols-5 items-end">
            {renderBottomTabItems()}
          </div>
        </nav>
      )}
    </div>
  );
}
