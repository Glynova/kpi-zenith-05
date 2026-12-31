import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import {
  Shield,
  ShieldCheck,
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
  Eye,
  CalendarClock,
} from "lucide-react";
import { BrandIdentity } from "@/components/brand-logo";
import { NotFoundView } from "@/components/not-found-view";
import { ShopLoadingState, StatusPill } from "@/components/shop-ui";
import { PLATFORM_ADMIN_ROLE_META } from "@/lib/admin-roles";
import { ADMIN_ROBOTS_META } from "@/lib/admin-route-security";
import { useTheme } from "@/lib/theme";
import { useAdminSession } from "@/lib/use-admin-session";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [{ title: "Daraven" }, ...ADMIN_ROBOTS_META.map((m) => ({ ...m }))],
  }),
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
  { to: "/admin/demo-requests", label: "Demo requests", icon: CalendarClock },
  { to: "/admin/country-packs", label: "Country Packs", icon: Globe2 },
  { to: "/admin/team", label: "Admin Team", icon: ShieldCheck },
  { to: "/admin/activity", label: "Activity", icon: ScrollText },
];

function AdminLayout() {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { theme, toggle: toggleTheme } = useTheme();
  const { isLoading, isError, error, isPlatformAdmin, role, capabilities, refetch } =
    useAdminSession();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-5 py-7 sm:px-8">
        <ShopLoadingState label="Opening page..." />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="w-full max-w-sm rounded-[14px] border border-border bg-card p-8 text-center shadow-xs">
          <div className="mx-auto mb-4 grid size-14 place-items-center rounded-[10px] bg-secondary text-primary">
            <Shield className="size-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-foreground">
            Could not verify access
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {error instanceof Error && error.message.includes("repair-admin-foundation.sql")
              ? error.message
              : "A temporary connection error interrupted the admin check. Please try again."}
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              Try again
            </button>
            <Link
              to="/dashboard"
              className="inline-flex h-11 w-full items-center justify-center rounded-[10px] border border-border bg-card px-5 text-sm font-semibold text-foreground transition hover:bg-muted/60"
            >
              Go to workspace
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isPlatformAdmin) {
    return <NotFoundView />;
  }

  const roleMeta = role ? PLATFORM_ADMIN_ROLE_META[role] : null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1040px] items-center justify-between gap-3 px-4 py-3 sm:px-6 md:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link to="/admin" className="inline-flex items-center">
              <BrandIdentity />
            </Link>
            <span className="hidden rounded-full bg-secondary px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider text-primary sm:inline-flex">
              Admin
            </span>
            {roleMeta && <StatusPill tone={roleMeta.tone}>{roleMeta.shortLabel}</StatusPill>}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/dashboard"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground hover:bg-muted/60"
            >
              <ArrowLeft className="size-3.5" />
              Workspace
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

        {capabilities.isReadOnly && (
          <div className="mx-auto mb-5 flex max-w-[920px] items-center gap-2 rounded-xl border border-border bg-card px-4 py-2 text-xs font-medium text-muted-foreground">
            <Eye className="size-4 shrink-0 text-primary" />
            Read-only mode
          </div>
        )}

        <Outlet />
      </div>
    </div>
  );
}
