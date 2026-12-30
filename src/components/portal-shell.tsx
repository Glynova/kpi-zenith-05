import type { ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowLeft, LogOut, Moon, Sun, type LucideIcon } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

export type PortalNavItem = { title: string; url: string; icon: LucideIcon };

/**
 * Shell shared by the Affiliate Partner Portal and the Platform Admin Portal.
 * Deliberately distinct from the ERP workspace chrome so it is always obvious
 * which surface you are on.
 */
export function PortalShell({
  label,
  tone,
  items,
  onSignOut,
  children,
}: {
  label: string;
  tone: "partner" | "admin";
  items: PortalNavItem[];
  onSignOut?: () => void;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { theme, toggle } = useTheme();

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-navy/95 text-white backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <BrandIdentity inverse />
            <Badge
              variant={tone === "admin" ? "destructive" : "secondary"}
              className={cn(
                "hidden shrink-0 rounded-md uppercase tracking-wide sm:inline-flex",
                tone === "partner" && "border-white/15 bg-white/10 text-white",
              )}
            >
              {label}
            </Badge>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="group min-h-10 rounded-full border border-white/15 bg-white/8 px-3 text-white/90 hover:bg-white/15 hover:text-white"
            >
              <Link to="/dashboard">
                <ArrowLeft className="size-4 transition-transform duration-150 group-hover:-translate-x-0.5" />
                <span className="sm:hidden">Shop</span>
                <span className="hidden sm:inline">Workspace</span>
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={toggle}
              aria-label="Toggle theme"
              className="text-white/80 hover:bg-white/10 hover:text-white"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Sign out"
              className="text-white/80 hover:bg-white/10 hover:text-white"
              onClick={() => {
                if (onSignOut) onSignOut();
                else void supabase.auth.signOut();
              }}
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
        <nav className="mx-auto max-w-7xl overflow-x-auto border-t border-white/8 px-4 sm:px-6">
          <ul className="flex min-w-max gap-1.5 py-2">
            {items.map((item) => {
              const active = pathname === item.url;
              return (
                <li key={item.url}>
                  <Link
                    to={item.url}
                    className={cn(
                      "flex min-h-11 items-center gap-2 whitespace-nowrap rounded-[10px] px-3 py-2 text-sm font-medium transition-colors sm:min-h-9 sm:py-1.5",
                      active
                        ? "bg-primary text-primary-foreground shadow-[var(--shadow-fab)]"
                        : "text-white/70 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <item.icon className="size-4 shrink-0" />
                    {item.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}

export function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
}) {
  return (
    <dl className="shop-card rounded-[20px] p-5">
      <div className="flex items-center justify-between gap-2">
        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          {label}
        </dt>
        {Icon && (
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-primary">
            <Icon className="size-4" />
          </span>
        )}
      </div>
      <dd className="mt-2 font-display text-2xl font-bold tracking-tight tabular-nums">{value}</dd>
    </dl>
  );
}
