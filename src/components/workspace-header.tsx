import { createContext, useContext, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { CreditCard, LogOut, Moon, Search, Settings as SettingsIcon, Sun } from "lucide-react";

import { AlertBell } from "@/components/alert-bell";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBusiness } from "@/lib/business-context";
import { titleCase } from "@/lib/format";
import { canAccessRoute } from "@/lib/permissions";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

type WorkspaceChromeValue = {
  openPalette: () => void;
  openMore: () => void;
  signOut: () => void;
  email: string | null;
};

const WorkspaceChromeContext = createContext<WorkspaceChromeValue>({
  openPalette: () => {},
  openMore: () => {},
  signOut: () => {},
  email: null,
});

export function WorkspaceChromeProvider({
  value,
  children,
}: {
  value: WorkspaceChromeValue;
  children: ReactNode;
}) {
  return (
    <WorkspaceChromeContext.Provider value={value}>{children}</WorkspaceChromeContext.Provider>
  );
}

export function useWorkspaceChrome() {
  return useContext(WorkspaceChromeContext);
}

function initialsFrom(email: string | null, businessName?: string | null) {
  if (email) {
    const local = email.split("@")[0] ?? "";
    const parts = local.split(/[._-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    if (local.length >= 2) return local.slice(0, 2).toUpperCase();
  }
  return (businessName ?? "D").slice(0, 2).toUpperCase();
}

/**
 * Right-side inline header utilities matching DeskHome / DeskMoney / DeskReports:
 * Search pill (⌘K), Notifications bell, Theme toggle, and Initials account menu.
 */
export function WorkspaceUtilityActions({
  compactMobile = false,
  hideSearch = false,
  bellAction,
}: {
  compactMobile?: boolean;
  hideSearch?: boolean;
  bellAction?: ReactNode;
}) {
  const navigate = useNavigate();
  const { business, role } = useBusiness();
  const { theme, toggle } = useTheme();
  const { openPalette, signOut, email } = useWorkspaceChrome();

  const initials = initialsFrom(email, business?.name);

  return (
    <div className="flex shrink-0 items-center gap-2.5">
      {!hideSearch && (
        <button
          type="button"
          onClick={openPalette}
          aria-label="Search (⌘K)"
          className="hidden h-12 cursor-pointer items-center gap-2.5 rounded-[20px] border border-border bg-card px-4 text-sm font-semibold text-muted-foreground shadow-xs transition-colors hover:border-primary/40 hover:text-foreground md:flex md:w-52 lg:w-72 xl:w-80"
        >
          <Search className="size-[18px] shrink-0" />
          <span className="flex-1 text-left">Search</span>
          <kbd className="rounded-md border border-border/80 px-1.5 py-0.5 text-[11px] font-bold text-muted-foreground">
            ⌘K
          </kbd>
        </button>
      )}

      {!hideSearch && (
        <button
          type="button"
          onClick={openPalette}
          aria-label="Quick search"
          className={cn(
            "grid size-11 cursor-pointer place-items-center rounded-[14px] border border-border bg-card text-foreground shadow-xs transition-colors hover:border-primary/40 md:hidden",
            compactMobile && "hidden",
          )}
        >
          <Search className="size-[19px]" />
        </button>
      )}

      {bellAction}

      <AlertBell className="size-11 rounded-[14px] border border-border bg-card shadow-xs hover:border-primary/40" />

      <button
        type="button"
        onClick={toggle}
        aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        className={cn(
          "size-11 cursor-pointer place-items-center rounded-[14px] border border-border bg-card text-foreground shadow-xs transition-colors hover:border-primary/40",
          compactMobile ? "hidden md:grid" : "grid",
        )}
      >
        {theme === "dark" ? (
          <Sun className="size-[19px] text-[#E0A32E]" />
        ) : (
          <Moon className="size-[19px] text-primary" />
        )}
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Account menu"
            className={cn(
              "size-11 cursor-pointer place-items-center rounded-full bg-primary/15 text-sm font-extrabold text-primary transition-colors hover:bg-primary/22",
              compactMobile ? "hidden md:grid" : "grid",
            )}
          >
            {initials}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="min-w-0">
            <span className="block truncate text-sm font-bold">{email ?? "Signed in"}</span>
            {business && (
              <span className="block truncate text-xs font-medium text-muted-foreground">
                {role ? `${titleCase(role)} · ` : ""}
                {business.name}
              </span>
            )}
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {canAccessRoute(role, "/settings") && (
            <DropdownMenuItem onClick={() => navigate({ to: "/settings" })}>
              <SettingsIcon className="size-4" /> Settings
            </DropdownMenuItem>
          )}
          {canAccessRoute(role, "/billing") && (
            <DropdownMenuItem onClick={() => navigate({ to: "/billing" })}>
              <CreditCard className="size-4" /> Plan and billing
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={signOut} className="text-destructive focus:text-destructive">
            <LogOut className="size-4" /> Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/**
 * Inline page header rendered directly inside workspace canvases (no sticky 72px header bar).
 */
export function WorkspaceHeader({
  subtitle,
  title,
  actions,
  bellAction,
  showUtilities = true,
  compactMobileUtilities = false,
  className,
}: {
  subtitle?: string;
  title: string;
  actions?: ReactNode;
  bellAction?: ReactNode;
  showUtilities?: boolean;
  compactMobileUtilities?: boolean;
  className?: string;
}) {
  return (
    <header className={cn("min-w-0 space-y-4", className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          {subtitle && (
            <span className="block text-[13px] font-medium text-muted-foreground">{subtitle}</span>
          )}
          <h1 className="truncate font-display text-[24px] font-extrabold tracking-tight sm:text-[26px]">
            {title}
          </h1>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {actions}
          {showUtilities && (
            <WorkspaceUtilityActions
              compactMobile={compactMobileUtilities}
              bellAction={bellAction}
            />
          )}
        </div>
      </div>
    </header>
  );
}
