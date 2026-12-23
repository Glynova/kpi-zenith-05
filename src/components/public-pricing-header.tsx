import { Link } from "@tanstack/react-router";
import { Moon, Sun, WifiOff } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { PublicPromoBanner } from "@/components/public-promo-banner";
import { useOnlineStatus } from "@/lib/pwa";
import { useShopStore } from "@/lib/shop-store";
import { useTheme } from "@/lib/theme";

export function PublicPricingHeader({ onUsePromo }: { onUsePromo?: (code: string) => void }) {
  const { theme, toggle: toggleTheme } = useTheme();
  const isOnline = useOnlineStatus();
  const { state } = useShopStore();

  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-md">
      <PublicPromoBanner mode="pricing" onUsePromo={onUsePromo} />

      <div className="mx-auto flex h-14 max-w-[1180px] items-center justify-between gap-4 px-4 sm:h-[68px] sm:gap-8 sm:px-7">
        <Link
          to="/"
          aria-label="Daraven ERP home"
          className="min-w-0 shrink-0 whitespace-nowrap focus-visible:outline-none [&_.brand-artwork]:h-7 sm:[&_.brand-artwork]:h-8"
        >
          <BrandIdentity />
        </Link>

        <nav
          aria-label="Public navigation"
          className="hidden items-center gap-7 text-sm font-medium text-muted-foreground md:flex"
        >
          <Link
            to="/solutions/pos"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
          >
            Retail POS
          </Link>
          <Link
            to="/inventory-accounting"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
          >
            ERP &amp; Inventory
          </Link>
          <Link
            to="/"
            hash="tutorial"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
          >
            Walkthrough
          </Link>
          <Link
            to="/global-tax-compliance"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
          >
            Tax Engine
          </Link>
          <Link
            to="/"
            hash="faq"
            className="shrink-0 whitespace-nowrap transition-colors hover:text-foreground"
          >
            FAQ
          </Link>
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
          {!isOnline && (
            <span
              role="status"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
            >
              <WifiOff className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">Offline</span>
            </span>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-primary/60 sm:size-10"
          >
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>

          {state.signedIn ? (
            <Link
              to="/dashboard"
              className="inline-flex h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 sm:h-10 sm:px-4"
            >
              Open shop
            </Link>
          ) : (
            <Link
              to="/auth"
              search={{ mode: "signin" }}
              className="inline-flex h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 sm:h-10 sm:px-4"
            >
              Login
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
