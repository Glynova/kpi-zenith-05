import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  CheckCircle2,
  CloudOff,
  Download,
  HardDriveDownload,
  RefreshCw,
  Share,
  Smartphone,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePWAInstall, usePwa } from "@/lib/pwa";
import { useShopStore } from "@/lib/shop-store";
import { useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { cn } from "@/lib/utils";

export function PwaInstallGuideDialog() {
  const { isIos, hasNativePrompt, installGuideOpen, setInstallGuideOpen, promptInstall } =
    usePWAInstall();

  return (
    <Dialog open={installGuideOpen} onOpenChange={setInstallGuideOpen}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <Smartphone className="size-4 text-primary" />
            Install Daraven app
          </DialogTitle>
        </DialogHeader>

        {isIos ? (
          <ol className="space-y-2.5 text-sm text-foreground">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                1
              </span>
              <span>
                Tap the <Share className="mx-0.5 inline size-3.5 text-primary" />{" "}
                <strong>Share</strong> button in Safari&apos;s toolbar.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                2
              </span>
              <span>
                Scroll down and tap <strong>Add to Home Screen</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                3
              </span>
              <span>
                Tap <strong>Add</strong> to launch Daraven offline anytime.
              </span>
            </li>
          </ol>
        ) : (
          <ol className="space-y-2.5 text-sm text-foreground">
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                1
              </span>
              <span>Open your browser menu or click the install icon in the address bar.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                2
              </span>
              <span>
                Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                3
              </span>
              <span>
                Installed access keeps your POS and saved shop data ready even without WiFi.
              </span>
            </li>
          </ol>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          {hasNativePrompt && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary/90"
            >
              <Download className="size-3.5" />
              Install now
            </button>
          )}
          <button
            type="button"
            onClick={() => setInstallGuideOpen(false)}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-card px-4 text-xs font-bold text-foreground hover:bg-muted"
          >
            Done
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PWAInstallButton({
  variant = "topbar",
  className,
}: {
  variant?: "sidebar" | "sidebar-compact" | "topbar" | "settings";
  className?: string;
}) {
  const { canInstall, isStandalone, promptInstall } = usePWAInstall();

  if (isStandalone || !canInstall) return null;

  if (variant === "sidebar-compact") {
    return (
      <button
        type="button"
        onClick={() => void promptInstall()}
        title="Install Daraven app"
        aria-label="Install Daraven app"
        className={cn(
          "grid size-10 place-items-center rounded-xl text-white/80 transition hover:bg-white/10 hover:text-white",
          className,
        )}
      >
        <Download className="size-4 shrink-0" />
      </button>
    );
  }

  if (variant === "sidebar") {
    return (
      <button
        type="button"
        onClick={() => void promptInstall()}
        className={cn(
          "flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold text-white/85 transition hover:bg-white/10 hover:text-white",
          className,
        )}
      >
        <span className="flex items-center gap-2.5">
          <Download className="size-4 shrink-0 text-gold" />
          <span className="whitespace-nowrap">Install app</span>
        </span>
        <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white/80">
          App
        </span>
      </button>
    );
  }

  if (variant === "settings") {
    return (
      <button
        type="button"
        onClick={() => void promptInstall()}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground hover:bg-primary/90",
          className,
        )}
      >
        <Download className="size-3.5" />
        Install app
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void promptInstall()}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-bold text-foreground transition hover:bg-muted sm:h-7 sm:min-h-0 sm:px-2 sm:text-[11px]",
        className,
      )}
    >
      <Download className="size-3.5 text-primary sm:size-3" />
      <span className="whitespace-nowrap">Install app</span>
    </button>
  );
}

export function SidebarConnectivityControl({ isCompact }: { isCompact: boolean }) {
  const { isOnline, offlineReadiness, prepareForOffline } = usePwa();
  const { offlinePendingCount, offlineSyncing } = useShopStore();

  const statusText = offlineSyncing
    ? "Syncing..."
    : !isOnline
      ? "Offline mode"
      : offlinePendingCount > 0
        ? "Pending sync"
        : offlineReadiness.status === "ready"
          ? "Ready offline"
          : "Online";

  const handlePrepare = () => {
    if (!isOnline || offlineReadiness.isPreparing) return;
    void prepareForOffline().then((ok) => {
      if (ok) toast.success("App saved for offline launch.");
      else toast.error("Could not finish saving offline copy right now.");
    });
  };

  if (isCompact) {
    return (
      <div className="flex flex-col items-center gap-1.5">
        <Link
          to="/offline-queue"
          title={`${statusText}${offlinePendingCount > 0 ? ` (${offlinePendingCount} waiting)` : ""}`}
          aria-label={statusText}
          className="relative grid size-10 place-items-center rounded-xl text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          {offlineSyncing ? (
            <RefreshCw className="size-4 animate-spin text-gold" />
          ) : isOnline ? (
            <Wifi className="size-4 text-emerald-400" />
          ) : (
            <WifiOff className="size-4 text-amber-400" />
          )}
          {offlinePendingCount > 0 && (
            <span className="absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-gold px-1 text-[9px] font-extrabold text-gold-foreground tabular-nums">
              {offlinePendingCount}
            </span>
          )}
        </Link>
        {isOnline && (
          <button
            type="button"
            onClick={handlePrepare}
            disabled={offlineReadiness.isPreparing}
            title={
              offlineReadiness.status === "ready"
                ? `Ready offline (${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes} pages) · Tap to refresh`
                : `Save offline copy (${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes} pages)`
            }
            aria-label="Save offline copy"
            className="grid size-10 place-items-center rounded-xl text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-60"
          >
            {offlineReadiness.isPreparing ? (
              <RefreshCw className="size-4 animate-spin text-gold" />
            ) : offlineReadiness.status === "ready" ? (
              <CheckCircle2 className="size-4 text-emerald-400" />
            ) : (
              <HardDriveDownload className="size-4 text-white/75" />
            )}
          </button>
        )}
        <PWAInstallButton variant="sidebar-compact" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <Link
        to="/offline-queue"
        className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-bold text-white/85 transition hover:bg-white/10 hover:text-white"
      >
        <span className="flex items-center gap-2.5">
          {offlineSyncing ? (
            <RefreshCw className="size-4 shrink-0 animate-spin text-gold" />
          ) : isOnline ? (
            <Wifi className="size-4 shrink-0 text-emerald-400" />
          ) : (
            <WifiOff className="size-4 shrink-0 text-amber-400" />
          )}
          <span className="whitespace-nowrap">{statusText}</span>
        </span>
        {offlinePendingCount > 0 ? (
          <span className="rounded-md bg-gold px-2 py-0.5 text-[10px] font-extrabold text-gold-foreground tabular-nums">
            {offlinePendingCount}
          </span>
        ) : (
          <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white/75 tabular-nums">
            {!isOnline
              ? "Local"
              : offlineReadiness.status === "ready"
                ? `${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes}`
                : "Synced"}
          </span>
        )}
      </Link>
      {isOnline && (
        <button
          type="button"
          onClick={handlePrepare}
          disabled={offlineReadiness.isPreparing}
          className="flex w-full items-center justify-between rounded-xl px-3 py-1.5 text-[11px] font-semibold text-white/75 transition hover:bg-white/10 hover:text-white disabled:opacity-60"
        >
          <span className="flex items-center gap-2">
            {offlineReadiness.isPreparing ? (
              <RefreshCw className="size-3.5 shrink-0 animate-spin text-gold" />
            ) : offlineReadiness.status === "ready" ? (
              <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
            ) : (
              <HardDriveDownload className="size-3.5 shrink-0 text-white/70" />
            )}
            <span className="whitespace-nowrap">
              {offlineReadiness.isPreparing
                ? `Saving ${offlineReadiness.cachedRouteCount}/${offlineReadiness.totalCoreRoutes}...`
                : offlineReadiness.status === "ready"
                  ? "Refresh offline copy"
                  : "Save offline copy"}
            </span>
          </span>
          {!offlineReadiness.isPreparing && (
            <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-white/70 tabular-nums">
              {offlineReadiness.cachedRouteCount}/{offlineReadiness.totalCoreRoutes}
            </span>
          )}
        </button>
      )}
      <PWAInstallButton variant="sidebar" />
    </div>
  );
}

export function OfflineTopStatusBar({
  pathname,
  hideInstallHint = false,
}: {
  pathname: string;
  hideInstallHint?: boolean;
}) {
  const { isOnline } = usePwa();
  const { canInstall, isStandalone } = usePWAInstall();
  const { offlineSales, offlineMutations, offlinePendingCount, offlineSyncing, syncOfflineQueue } =
    useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();
  const [installDismissed, setInstallDismissed] = useState(false);

  const failedCount =
    offlineSales.filter((s) => s.status === "failed").length +
    offlineMutations.filter((m) => m.status === "failed").length;

  const hasUrgentStatus = !isOnline || offlineSyncing || offlinePendingCount > 0 || failedCount > 0;
  const showInstallHint =
    !hideInstallHint && !hasUrgentStatus && canInstall && !isStandalone && !installDismissed;

  if (!hasUrgentStatus && !showInstallHint) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex min-h-10 w-full flex-wrap items-center justify-between gap-2 border-b px-4 py-1.5 text-xs sm:min-h-9 sm:flex-nowrap sm:gap-3 sm:px-6 lg:px-8",
        !isOnline || offlinePendingCount > 0
          ? "border-warning/30 bg-warning/10 text-foreground"
          : failedCount > 0
            ? "border-destructive/30 bg-destructive/10 text-foreground"
            : "border-border/70 bg-card/90 text-muted-foreground",
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {offlineSyncing ? (
          <RefreshCw className="size-3.5 shrink-0 animate-spin text-primary" />
        ) : !isOnline ? (
          <WifiOff className="size-3.5 shrink-0 text-warning" />
        ) : failedCount > 0 ? (
          <AlertCircle className="size-3.5 shrink-0 text-destructive" />
        ) : offlinePendingCount > 0 ? (
          <CloudOff className="size-3.5 shrink-0 text-warning" />
        ) : (
          <Wifi className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        )}

        <span className="truncate font-semibold">
          {offlineSyncing
            ? `Syncing ${offlinePendingCount} saved update${offlinePendingCount === 1 ? "" : "s"}...`
            : !isOnline
              ? offlinePendingCount > 0
                ? `Offline mode · ${offlinePendingCount} update${offlinePendingCount === 1 ? "" : "s"} saved`
                : "Offline mode · Saved shop data"
              : failedCount > 0
                ? `${failedCount} saved update${failedCount === 1 ? "" : "s"} could not sync`
                : offlinePendingCount > 0
                  ? `${offlinePendingCount} saved update${offlinePendingCount === 1 ? "" : "s"} ready to send`
                  : "Offline POS ready"}
        </span>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {isOnline && offlinePendingCount > 0 && !offlineSyncing && !isReadOnly && (
          <button
            type="button"
            onClick={() => {
              void syncOfflineQueue()
                .then((count) => {
                  if (count > 0) {
                    toast.success(`Synced ${count} update${count === 1 ? "" : "s"}.`);
                  } else if (failedCount > 0 && pathname !== "/offline-queue") {
                    toast.info("Open Review to retry or discard failed updates.");
                  }
                })
                .catch((err) => {
                  toast.error(err instanceof Error ? err.message : "Could not sync yet.");
                });
            }}
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-bold text-foreground transition hover:bg-muted sm:h-6 sm:min-h-0 sm:px-2 sm:text-[11px]"
          >
            <RefreshCw className="size-3" />
            Sync now
          </button>
        )}

        {offlinePendingCount > 0 && pathname !== "/offline-queue" && (
          <Link
            to="/offline-queue"
            className="inline-flex min-h-8 items-center px-1 font-bold text-primary underline-offset-2 hover:underline sm:min-h-0"
          >
            Review
          </Link>
        )}

        {!hideInstallHint && !isStandalone && canInstall && <PWAInstallButton variant="topbar" />}

        {showInstallHint && (
          <button
            type="button"
            onClick={() => setInstallDismissed(true)}
            aria-label="Dismiss install reminder"
            className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground sm:size-6"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
