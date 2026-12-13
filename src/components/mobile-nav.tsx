import { Link, useRouterState } from "@tanstack/react-router";
import {
  Home,
  ShoppingCart,
  Boxes,
  Wallet,
  BarChart3,
  LayoutGrid,
  Moon,
  Sun,
  Search,
  LogOut,
  Store,
  HelpCircle,
  ChevronRight,
  Globe,
  Sparkles,
  ShieldCheck,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { useBusiness } from "@/lib/business-context";
import { canAccessRoute } from "@/lib/permissions";
import { MORE_TILES } from "@/lib/nav";
import { useTheme } from "@/lib/theme";
import { titleCase } from "@/lib/format";
import { useSubscription } from "@/lib/use-subscription";
import { BrandIdentity } from "@/components/brand-logo";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

function usePrimaryDestinations() {
  const { role, feature } = useBusiness();
  const canPos = canAccessRoute(role, "/pos") && feature("enable_pos");
  const sellUrl = canPos ? "/pos" : canAccessRoute(role, "/sales") ? "/sales" : "/dashboard";
  const stockUrl = canAccessRoute(role, "/stock")
    ? "/stock"
    : canAccessRoute(role, "/inventory")
      ? "/inventory"
      : "/dashboard";
  const moneyUrl = canAccessRoute(role, "/money")
    ? "/money"
    : canAccessRoute(role, "/expenses")
      ? "/expenses"
      : "/dashboard";

  const tabletTabs = [
    {
      title: "Home",
      url: "/dashboard",
      icon: Home,
      prefixes: ["/dashboard"],
    },
    {
      title: "Sell",
      url: sellUrl,
      icon: ShoppingCart,
      prefixes: ["/pos", "/sales"],
    },
    {
      title: "Stock",
      url: stockUrl,
      icon: Boxes,
      prefixes: [
        "/stock",
        "/products",
        "/inventory",
        "/restock",
        "/wastage",
        "/stock-counts",
        "/transfers",
        "/purchase-orders",
        "/categories",
        "/suppliers",
        "/units",
        "/batches",
        "/serials",
      ],
    },
    {
      title: "Money",
      url: moneyUrl,
      icon: Wallet,
      prefixes: [
        "/money",
        "/expenses",
        "/cash-flow",
        "/receivables",
        "/payables",
        "/ar-aging",
        "/tax",
        "/daily-close",
      ],
    },
    {
      title: "Reports",
      url: "/reports",
      icon: BarChart3,
      prefixes: ["/reports", "/analytics"],
    },
  ].filter((t, idx, arr) => {
    if (!canAccessRoute(role, t.url)) return false;
    return arr.findIndex((x) => x.url === t.url) === idx;
  });

  return { sellUrl, stockUrl, moneyUrl, tabletTabs };
}

/**
 * Tablet-only compact 88px left rail (768px..1279px).
 * Hidden automatically on /pos so Tablet Sell renders full-bleed (TabletPOSDark).
 */
export function TabletRail({ onOpenMore }: { onOpenMore: () => void }) {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { tabletTabs } = usePrimaryDestinations();

  if (pathname === "/pos" || pathname.startsWith("/pos/")) {
    return null;
  }

  return (
    <aside
      aria-label="Tablet navigation"
      className="sticky top-0 hidden h-svh w-[88px] shrink-0 flex-col items-center gap-1.5 border-r border-border bg-card py-5 text-card-foreground md:flex xl:hidden"
    >
      <Link to="/dashboard" className="mb-3.5 flex size-10 items-center justify-center rounded-xl">
        <BrandIdentity compact />
      </Link>

      <nav className="flex flex-1 flex-col items-center gap-1.5">
        {tabletTabs.map((t) => {
          const active = t.prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));
          return (
            <Link
              key={t.url}
              to={t.url}
              className={cn(
                "flex w-[72px] flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-bold transition-colors",
                active
                  ? "bg-primary/14 text-primary"
                  : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              <t.icon className="size-[22px]" />
              <span className="truncate px-1">{t.title}</span>
            </Link>
          );
        })}
      </nav>

      <button
        type="button"
        onClick={onOpenMore}
        className="flex w-[72px] cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl py-2.5 text-[11px] font-bold text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
      >
        <LayoutGrid className="size-[22px]" />
        <span>More</span>
      </button>
    </aside>
  );
}

/**
 * Phone-only floating rounded bottom bar (<768px) matching NavDark.dc
 * with center elevated primary Sell CTA and Stock / Money hub shortcuts.
 */
export function MobileBottomNav({ onOpenMore }: { onOpenMore: () => void }) {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { role } = useBusiness();
  const { sellUrl, stockUrl, moneyUrl } = usePrimaryDestinations();

  const homeActive = pathname === "/dashboard";
  const stockActive = [
    "/stock",
    "/products",
    "/inventory",
    "/restock",
    "/wastage",
    "/stock-counts",
    "/categories",
    "/suppliers",
    "/units",
  ].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const moneyActive = [
    "/money",
    "/expenses",
    "/cash-flow",
    "/receivables",
    "/payables",
    "/ar-aging",
    "/tax",
    "/daily-close",
  ].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const sellActive = pathname === sellUrl || pathname.startsWith(`${sellUrl}/`);

  const canStock = canAccessRoute(role, stockUrl);
  const canMoney = canAccessRoute(role, moneyUrl);

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-30 rounded-t-[28px] border-t border-border/80 bg-card/95 px-2 pb-[calc(0.4rem+env(safe-area-inset-bottom))] pt-2 shadow-[0_-4px_24px_rgba(8,30,80,0.12)] backdrop-blur-xl md:hidden"
    >
      <ul className="mx-auto flex max-w-md items-center justify-between [&>li]:min-w-0 [&>li]:flex-1">
        <li>
          <Link
            to="/dashboard"
            className={cn(
              "flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold transition-colors",
              homeActive ? "text-primary" : "text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "grid h-8 w-14 place-items-center rounded-2xl transition-colors",
                homeActive && "bg-primary/15",
              )}
            >
              <Home className="size-5" />
            </span>
            <span className="truncate">Home</span>
          </Link>
        </li>

        <li>
          {canStock ? (
            <Link
              to={stockUrl}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold transition-colors",
                stockActive ? "text-primary" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "grid h-8 w-14 place-items-center rounded-2xl transition-colors",
                  stockActive && "bg-primary/15",
                )}
              >
                <Boxes className="size-5" />
              </span>
              <span className="truncate">Stock</span>
            </Link>
          ) : (
            <span className="block min-h-12" />
          )}
        </li>

        <li className="relative flex justify-center">
          <Link
            to={sellUrl}
            aria-label="Sell"
            className={cn(
              "relative -mt-6 flex size-[60px] items-center justify-center rounded-full border-[5px] border-card bg-primary text-primary-foreground shadow-[0_10px_24px_rgba(42,87,245,0.42)] transition-transform active:scale-95",
              sellActive && "ring-2 ring-primary/40",
            )}
          >
            <ShoppingCart className="size-6" />
          </Link>
        </li>

        <li>
          {canMoney ? (
            <Link
              to={moneyUrl}
              className={cn(
                "flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold transition-colors",
                moneyActive ? "text-primary" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "grid h-8 w-14 place-items-center rounded-2xl transition-colors",
                  moneyActive && "bg-primary/15",
                )}
              >
                <Wallet className="size-5" />
              </span>
              <span className="truncate">Money</span>
            </Link>
          ) : (
            <span className="block min-h-12" />
          )}
        </li>

        <li>
          <button
            type="button"
            onClick={onOpenMore}
            className="flex min-h-12 w-full cursor-pointer flex-col items-center justify-center gap-1 text-[11px] font-bold text-muted-foreground transition-colors hover:text-foreground"
          >
            <span className="grid h-8 w-14 place-items-center rounded-2xl">
              <LayoutGrid className="size-5" />
            </span>
            <span>More</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

/**
 * Full 2-column plain-English module drawer matching MoreDark.dc
 * shared by TabletRail ("More") and MobileBottomNav ("More").
 */
export function MoreNavSheet({
  open,
  onOpenChange,
  onOpenPalette,
  onSignOut,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenPalette: () => void;
  onSignOut: () => void;
}) {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { business, role, feature } = useBusiness();
  const { theme, toggle } = useTheme();
  const { isTrialing, trialDaysLeft, effectivePlan } = useSubscription();

  const visibleTiles = MORE_TILES.filter(
    (t) => canAccessRoute(role, t.url) && (!t.feature || feature(t.feature)),
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full max-w-md flex-col bg-background p-0">
        <SheetHeader className="border-b border-border/70 px-5 py-4 text-left">
          <div className="flex items-center justify-between pr-8">
            <SheetTitle className="text-[26px] font-extrabold tracking-tight">More</SheetTitle>
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={() => {
                onOpenChange(false);
                onOpenPalette();
              }}
            >
              <Search className="size-3.5" /> Search
            </Button>
          </div>
          <SheetDescription className="sr-only">
            Browse all accessible shop tools and settings.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {business && (
            <div className="shop-card flex items-center gap-3 p-4">
              <span className="grid size-[52px] shrink-0 place-items-center rounded-[12px] bg-navy text-gold">
                <Store className="size-6" />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-[17px] font-extrabold">{business.name}</span>
                <span className="block text-[13px] font-medium text-muted-foreground">
                  {role ? titleCase(role) : "Member"}
                </span>
              </div>
              {canAccessRoute(role, "/billing") && (
                <Link
                  to="/billing"
                  onClick={() => onOpenChange(false)}
                  className="shrink-0 rounded-[8px] bg-warning/15 px-2.5 py-1 text-xs font-bold text-warning"
                >
                  {isTrialing && typeof trialDaysLeft === "number"
                    ? `Free trial · ${trialDaysLeft}d`
                    : `${effectivePlan?.name ?? "Free"}`}
                </Link>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            {visibleTiles.map((tile) => {
              const active = pathname === tile.url || pathname.startsWith(`${tile.url}/`);
              return (
                <Link
                  key={tile.url}
                  to={tile.url}
                  onClick={() => onOpenChange(false)}
                  className={cn(
                    "shop-card flex flex-col gap-3 p-4 text-left",
                    active && "border-primary bg-primary/10",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-11 place-items-center rounded-[10px]",
                      tile.bgClass,
                      tile.fgClass,
                    )}
                  >
                    <tile.icon className="size-[22px]" />
                  </span>
                  <div className="min-w-0">
                    <span className="block truncate text-[15px] font-extrabold">{tile.title}</span>
                    <span className="block truncate text-[13px] font-medium text-muted-foreground">
                      {tile.subtitle}
                    </span>
                  </div>
                </Link>
              );
            })}

            <Link
              to="/"
              onClick={() => onOpenChange(false)}
              className="shop-card flex flex-col gap-3 p-4 text-left"
            >
              <span className="grid size-11 place-items-center rounded-[10px] bg-navy text-gold">
                <Globe className="size-[22px]" />
              </span>
              <div className="min-w-0">
                <span className="block truncate text-[15px] font-extrabold">Website preview</span>
                <span className="block truncate text-[13px] font-medium text-muted-foreground">
                  What visitors see
                </span>
              </div>
            </Link>

            <Link
              to="/affiliate"
              onClick={() => onOpenChange(false)}
              className="shop-card flex flex-col gap-3 p-4 text-left"
            >
              <span className="grid size-11 place-items-center rounded-[10px] bg-warning/15 text-warning">
                <Sparkles className="size-[22px]" />
              </span>
              <div className="min-w-0">
                <span className="block truncate text-[15px] font-extrabold">Partner program</span>
                <span className="block truncate text-[13px] font-medium text-muted-foreground">
                  Earn by sharing
                </span>
              </div>
            </Link>

            {role === "owner" || role === "admin" ? (
              <Link
                to="/admin"
                onClick={() => onOpenChange(false)}
                className="shop-card flex flex-col gap-3 p-4 text-left"
              >
                <span className="grid size-11 place-items-center rounded-[10px] bg-navy text-gold">
                  <ShieldCheck className="size-[22px]" />
                </span>
                <div className="min-w-0">
                  <span className="block truncate text-[15px] font-extrabold">Admin console</span>
                  <span className="block truncate text-[13px] font-medium text-muted-foreground">
                    Platform oversight
                  </span>
                </div>
              </Link>
            ) : null}
          </div>

          <div className="shop-card divide-y divide-border/80 px-4 py-1">
            <button
              type="button"
              onClick={toggle}
              className="flex h-14 w-full cursor-pointer items-center gap-3 text-left text-[15px] font-bold"
            >
              {theme === "dark" ? (
                <Sun className="size-5 text-gold" />
              ) : (
                <Moon className="size-5 text-primary" />
              )}
              <span className="flex-1">Switch to {theme === "dark" ? "light" : "dark"} theme</span>
              <ChevronRight className="size-[18px] text-muted-foreground" />
            </button>
            <Link
              to="/terms"
              onClick={() => onOpenChange(false)}
              className="flex h-14 items-center gap-3 text-[15px] font-bold"
            >
              <HelpCircle className="size-5 text-muted-foreground" />
              <span className="flex-1">Help and legal</span>
              <ChevronRight className="size-[18px] text-muted-foreground" />
            </Link>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                onSignOut();
              }}
              className="flex h-14 w-full cursor-pointer items-center gap-3 text-left text-[15px] font-bold text-destructive"
            >
              <LogOut className="size-5" />
              <span className="flex-1">Log out</span>
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
