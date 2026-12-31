import { Suspense } from "react";
import {
  createFileRoute,
  Link,
  Outlet,
  useRouterState,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import {
  Handshake,
  Link2,
  Users,
  Store,
  BadgeDollarSign,
  Banknote,
  Ticket,
  Image,
  Settings,
  ArrowLeft,
  Moon,
  Sun,
} from "lucide-react";
import { BrandIdentity } from "@/components/brand-logo";
import { RouteErrorFallback } from "@/components/route-error-fallback";
import { ShopLoadingState } from "@/components/shop-ui";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

function AffiliateError(props: ErrorComponentProps) {
  return (
    <div className="min-h-screen bg-background px-4 py-12 text-foreground">
      <RouteErrorFallback {...props} homeTo="/affiliate" homeLabel="Partner home" />
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/affiliate")({
  component: AffiliateLayout,
  errorComponent: AffiliateError,
});

const LINKS = [
  { to: "/affiliate", label: "Home", icon: Handshake },
  { to: "/affiliate/link", label: "My link", icon: Link2 },
  { to: "/affiliate/referrals", label: "Signups", icon: Users },
  { to: "/affiliate/customers", label: "Paying shops", icon: Store },
  { to: "/affiliate/commissions", label: "Earnings", icon: BadgeDollarSign },
  { to: "/affiliate/payouts", label: "Payouts", icon: Banknote },
  { to: "/affiliate/promo-codes", label: "Promos", icon: Ticket },
  { to: "/affiliate/assets", label: "Share kit", icon: Image },
  { to: "/affiliate/settings", label: "Payout info", icon: Settings },
];

function AffiliateLayout() {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { theme, toggle: toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1040px] items-center justify-between gap-3 px-4 py-3 sm:px-6 md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/affiliate" className="inline-flex items-center">
              <BrandIdentity />
            </Link>
            <span className="hidden rounded-full bg-secondary px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-primary sm:inline-flex">
              Partners
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/dashboard"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
            >
              <ArrowLeft className="size-3.5" />
              <span>Workspace</span>
            </Link>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              className="grid size-9 place-items-center rounded-full border border-border bg-card text-foreground hover:bg-muted/60"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1040px] px-4 py-6 sm:px-6 md:px-8 md:py-8">
        <div className="mx-auto mb-5 max-w-[920px]">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 md:flex-wrap md:overflow-visible md:pb-0">
            {LINKS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={cn(
                    "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-xs font-semibold transition",
                    active
                      ? "bg-pill-active text-pill-active-foreground shadow-sm"
                      : "bg-card text-muted-foreground ring-1 ring-border hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
        <Suspense fallback={<ShopLoadingState label="Loading partner page..." />}>
          <Outlet />
        </Suspense>
      </div>
    </div>
  );
}
