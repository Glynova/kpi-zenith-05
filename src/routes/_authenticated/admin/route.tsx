import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import {
  Shield,
  Store,
  Users,
  CreditCard,
  Handshake,
  Banknote,
  Ticket,
  ScrollText,
  ArrowLeft,
  Moon,
  Sun,
  Globe2,
} from "lucide-react";
import { BrandIdentity } from "@/components/brand-logo";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin")({
  component: AdminLayout,
});

const ADMIN_LINKS = [
  { to: "/admin", label: "Overview", icon: Shield },
  { to: "/admin/businesses", label: "Shops", icon: Store },
  { to: "/admin/users", label: "Users", icon: Users },
  { to: "/admin/subscriptions", label: "Plans", icon: CreditCard },
  { to: "/admin/affiliates", label: "Partners", icon: Handshake },
  { to: "/admin/payouts", label: "Payouts", icon: Banknote },
  { to: "/admin/promo-codes", label: "Promos", icon: Ticket },
  { to: "/admin/country-packs", label: "Country Packs", icon: Globe2 },
  { to: "/admin/activity", label: "Activity", icon: ScrollText },
];

function AdminLayout() {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { theme, toggle: toggleTheme } = useTheme();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1040px] items-center justify-between gap-3 px-4 py-3 sm:px-6 md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/admin" className="inline-flex items-center">
              <BrandIdentity />
            </Link>
            <span className="hidden rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-primary sm:inline-flex">
              Admin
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
            {ADMIN_LINKS.map((item) => {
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
        <Outlet />
      </div>
    </div>
  );
}
