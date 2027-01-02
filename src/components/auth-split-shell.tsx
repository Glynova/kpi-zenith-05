import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Check, Moon, ShieldCheck, Store, Sun, WifiOff } from "lucide-react";

import { BrandIdentity } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const AUTH_HIGHLIGHTS = [
  {
    icon: WifiOff,
    title: "Keep selling offline",
    description: "Fast POS checkout with automatic sync when your connection returns.",
  },
  {
    icon: Store,
    title: "Inventory & accounting together",
    description: "FIFO/AVCO costing, recipes, payables, receivables, and live reports.",
  },
  {
    icon: ShieldCheck,
    title: "Tax & team ready",
    description: "Role-based access, staff PIN clock-in, audit trails, and compliance exports.",
  },
] as const;

export function getPasswordChecks(password: string) {
  return [
    { id: "len", label: "At least 8 characters", met: password.length >= 8 },
    { id: "upper", label: "One uppercase letter", met: /[A-Z]/.test(password) },
    { id: "num", label: "One number", met: /\d/.test(password) },
  ];
}

export function isStrongEnoughPassword(password: string): boolean {
  return getPasswordChecks(password).every((rule) => rule.met);
}

export function PasswordChecklist({ password }: { password: string }) {
  const checks = getPasswordChecks(password);
  return (
    <ul className="space-y-1 pt-1 text-xs" aria-live="polite">
      {checks.map((rule) => (
        <li
          key={rule.id}
          className={cn(
            "flex items-center gap-1.5 transition-colors",
            rule.met ? "text-success" : "text-muted-foreground",
          )}
        >
          <Check className={cn("size-3.5 shrink-0", rule.met ? "opacity-100" : "opacity-35")} />
          <span>{rule.label}</span>
        </li>
      ))}
    </ul>
  );
}

export function AuthSplitShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { theme, toggle } = useTheme();

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto grid min-h-dvh w-full max-w-[1280px] lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
        {/* Left brand showcase panel (desktop) */}
        <aside className="hidden p-6 lg:flex lg:flex-col">
          <div className="shop-navy-metallic-card flex h-full flex-col justify-between p-10">
            <div className="space-y-10">
              <Link to="/" aria-label="Daraven home" className="inline-flex">
                <BrandIdentity inverse />
              </Link>

              <div className="max-w-md space-y-4">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/70">
                  Daraven ERP &amp; POS
                </p>
                <h2 className="shop-hero-fluid font-display font-extrabold tracking-tight text-white">
                  Run your shop from one workspace.
                </h2>
                <p className="shop-body-fluid text-white/75">
                  Sell fast, track stock accurately, manage staff shifts, and stay ready for tax
                  season across every branch.
                </p>
              </div>

              <ul className="space-y-5">
                {AUTH_HIGHLIGHTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.title} className="flex items-start gap-3.5">
                      <span className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-white/15 bg-white/10 text-white">
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{item.title}</p>
                        <p className="mt-0.5 text-sm leading-relaxed text-white/70">
                          {item.description}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/10 pt-6 text-xs text-white/65">
              <Link to="/terms" className="hover:text-white hover:underline">
                Terms of Service
              </Link>
              <Link to="/privacy" className="hover:text-white hover:underline">
                Privacy Policy
              </Link>
              <span className="ml-auto">Daraven</span>
            </div>
          </div>
        </aside>

        {/* Right form column */}
        <main className="flex flex-col justify-between px-4 py-6 sm:px-8 lg:py-10">
          <div className="flex items-center justify-between gap-3">
            <Link to="/" aria-label="Daraven home" className="lg:invisible">
              <BrandIdentity />
            </Link>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggle}
              aria-label="Toggle theme"
              className="min-h-10 min-w-10 rounded-[10px]"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>
          </div>

          <div className="mx-auto my-8 w-full max-w-[440px] space-y-6">
            <div className="space-y-1.5">
              <h1 className="shop-title-fluid font-display font-extrabold tracking-tight text-foreground">
                {title}
              </h1>
              <p className="text-sm leading-relaxed text-muted-foreground">{subtitle}</p>
            </div>

            <div className="shop-card p-6 sm:p-7">{children}</div>

            {footer ? <div className="space-y-3 text-center text-sm">{footer}</div> : null}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-muted-foreground lg:justify-between">
            <Link to="/" className="hover:text-foreground hover:underline">
              Back to home
            </Link>
            <div className="flex items-center gap-4">
              <Link to="/terms" className="hover:text-foreground hover:underline">
                Terms of Service
              </Link>
              <Link to="/privacy" className="hover:text-foreground hover:underline">
                Privacy Policy
              </Link>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
