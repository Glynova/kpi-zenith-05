import { Link, useRouterState } from "@tanstack/react-router";
import { Command } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { useBusiness } from "@/lib/business-context";
import { canAccessRoute } from "@/lib/permissions";
import { PRIMARY_SIDEBAR_ITEMS } from "@/lib/nav";
import { useSubscription } from "@/lib/use-subscription";
import { BrandIdentity } from "@/components/brand-logo";
import { cn } from "@/lib/utils";

/**
 * 240px deep navy desktop sidebar matching DeskHome / DeskStock / DeskMoney:
 * BrandIdentity -> interactive Shop Switcher -> 7 flat primary links -> Free trial gold card.
 */
export function AppSidebar({ onOpenPalette }: { onOpenPalette?: () => void }) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const { role, feature } = useBusiness();
  const { isTrialing, trialDaysLeft, effectivePlan } = useSubscription();

  const items = PRIMARY_SIDEBAR_ITEMS.filter((item) => {
    if (!canAccessRoute(role, item.url)) return false;
    if (item.feature && !feature(item.feature)) return false;
    return true;
  });

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="px-4 pb-2 pt-6">
        <div className="flex items-center px-1 pb-3">
          <Link to="/dashboard" className="inline-flex items-center">
            <BrandIdentity compact={collapsed} inverse />
          </Link>
        </div>
      </SidebarHeader>

      <SidebarContent className="px-2 py-2">
        <SidebarGroup className="p-2">
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {items.map((item) => {
                const active = item.matchPrefixes.some(
                  (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
                );
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      asChild
                      isActive={active}
                      tooltip={item.label}
                      className={cn(
                        "h-[44px] rounded-[10px] px-3.5 text-[14px] font-bold transition-colors",
                        active
                          ? "bg-primary text-primary-foreground"
                          : "text-white/[0.78] hover:bg-white/[0.08] hover:text-white",
                      )}
                    >
                      <Link to={item.url} className="flex items-center gap-3">
                        <item.icon className="size-5 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-2.5 p-4 pt-2">
        {!collapsed && canAccessRoute(role, "/billing") && (
          <Link
            to="/billing"
            className="block rounded-[12px] border border-white/10 bg-white/8 p-3.5 transition-colors hover:bg-white/12"
          >
            <span className="block text-[14px] font-extrabold text-gold">
              {isTrialing ? "Free trial" : `${effectivePlan?.name ?? "Free"} plan`}
            </span>
            <span className="mt-0.5 block text-[13px] text-white/85">
              {isTrialing && typeof trialDaysLeft === "number"
                ? `${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"} left`
                : "Manage features & limits"}
            </span>
            <span className="mt-2.5 block text-[13px] font-extrabold text-white">See plans</span>
          </Link>
        )}
        {collapsed && (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={onOpenPalette}
                tooltip="Search (⌘K)"
                className="rounded-xl border border-sidebar-border bg-white/[0.06] text-sidebar-foreground/90 hover:bg-white/[0.12]"
              >
                <Command className="size-4 shrink-0" />
                <span className="truncate text-[13px] font-semibold">Quick search</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
