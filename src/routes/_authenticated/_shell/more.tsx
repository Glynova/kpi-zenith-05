import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Users,
  LineChart,
  UserCog,
  CalendarClock,
  Globe2,
  ScrollText,
  Settings,
  Shield,
  Handshake,
  Sparkles,
  Gift,
  Star,
  HelpCircle,
  Type,
  Download,
  MonitorSmartphone,
  ScanBarcode,
  Mail,
  Calculator,
} from "lucide-react";

import {
  GroupCard,
  IconTile,
  ListRow,
  SearchField,
  ShopEmptySearchState,
  ShopLogoBadge,
  StatusPill,
} from "@/components/shop-ui";
import { getOnlineSellingItemMeta } from "@/lib/commerce/availability";
import { packMoreGroupColumns, type MoreGroupId } from "@/lib/more-layout";
import { useShopStore } from "@/lib/shop-store";
import { useAdminSession } from "@/lib/use-admin-session";
import { useStaffShiftToggle } from "@/lib/use-shift-toggle";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/more")({
  component: MoreDirectoryPage,
});

function useMoreColumnCount(): 1 | 2 {
  const [cols, setCols] = useState<1 | 2>(() => {
    if (typeof window === "undefined") return 1;
    return window.matchMedia("(min-width: 768px)").matches ? 2 : 1;
  });

  useEffect(() => {
    const mdQuery = window.matchMedia("(min-width: 768px)");
    const update = () => setCols(mdQuery.matches ? 2 : 1);

    update();
    mdQuery.addEventListener("change", update);
    return () => {
      mdQuery.removeEventListener("change", update);
    };
  }, []);

  return cols;
}

function MoreDirectoryPage() {
  const navigate = useNavigate();
  const { state } = useShopStore();
  const { isPlatformAdmin } = useAdminSession();
  const { currentStaff, shiftSummary } = useStaffShiftToggle();
  const [query, setQuery] = useState("");
  const columnCount = useMoreColumnCount();

  const unreadCount = state.notifications.filter((n) => n.unread).length;

  const groups: {
    id: MoreGroupId;
    heading: string;
    items: {
      label: string;
      sub?: string;
      icon: typeof Users;
      tone: "blue" | "amber" | "green" | "pink" | "violet" | "red" | "slate";
      to: string;
      disabled?: boolean;
      statusLabel?: string;
      statusTone?: "green" | "amber" | "slate";
    }[];
  }[] = useMemo(() => {
    const onlineSellingMeta = getOnlineSellingItemMeta();
    return [
      {
        id: "customers",
        heading: "Customers & channels",
        items: [
          {
            label: "Customers",
            sub: `${state.customers.length} saved`,
            icon: Users,
            tone: "blue",
            to: "/customers",
          },
          {
            label: "Loyalty & rewards",
            icon: Star,
            tone: "amber",
            to: "/loyalty",
          },
          {
            label: "Gift cards",
            icon: Gift,
            tone: "pink",
            to: "/gift-cards",
          },
          {
            label: "Online selling",
            icon: Globe2,
            tone: "violet",
            to: onlineSellingMeta.to,
            disabled: onlineSellingMeta.disabled,
            statusLabel: onlineSellingMeta.statusLabel,
          },
          {
            label: "Cashier home",
            icon: MonitorSmartphone,
            tone: "blue",
            to: "/cashier-home",
          },
        ],
      },
      {
        id: "operations",
        heading: "Operations & insights",
        items: [
          {
            label: "Insights",
            icon: LineChart,
            tone: "violet",
            to: "/analytics",
          },
          {
            label: "Costing calculator",
            sub: "Margins, VAT, break-even & channels",
            icon: Calculator,
            tone: "amber",
            to: "/costing-calculator",
          },
          {
            label: "Activity",
            icon: ScrollText,
            tone: "slate",
            to: "/audit-logs",
          },
          {
            label: "Back up & export",
            icon: Download,
            tone: "green",
            to: "/backup",
          },
        ],
      },
      {
        id: "team",
        heading: "Team & storefront",
        items: [
          {
            label: "Staff",
            sub: `${state.staff.length} people`,
            icon: UserCog,
            tone: "blue",
            to: "/employees",
          },
          {
            label: "Time clock",
            sub: currentStaff
              ? `${shiftSummary.label}${shiftSummary.startedAtLabel ? ` · In ${shiftSummary.startedAtLabel}` : ""} · Alt+T`
              : "ID & barcode time-in",
            icon: ScanBarcode,
            tone: "green",
            to: "/time-clock",
            statusLabel: currentStaff ? shiftSummary.label : undefined,
            statusTone: currentStaff ? (shiftSummary.isOnShift ? "green" : "amber") : undefined,
          },
          {
            label: "Employee payslips",
            icon: CalendarClock,
            tone: "green",
            to: "/attendance",
          },
          {
            label: "Website preview",
            icon: Sparkles,
            tone: "green",
            to: "/website",
          },
          {
            label: "Partner program",
            icon: Handshake,
            tone: "violet",
            to: "/affiliate",
          },
        ],
      },
      {
        id: "settings",
        heading: "Shop settings & help",
        items: [
          {
            label: "Gmail",
            sub: "Send emails, drafts & sent",
            icon: Mail,
            tone: "blue",
            to: "/gmail",
          },
          {
            label: "Reports & Tax",
            sub: "Daily close, summary & accountant mode",
            icon: LineChart,
            tone: "amber",
            to: "/tax",
          },
          {
            label: "Store & Tax Setup",
            sub: "Profile, receipts, numbering & tax",
            icon: Settings,
            tone: "blue",
            to: "/settings",
          },
          {
            label: "Text size & simple mode",
            icon: Type,
            tone: "violet",
            to: "/text-size",
          },
          {
            label: "Help center",
            icon: HelpCircle,
            tone: "blue",
            to: "/help",
          },
          ...(isPlatformAdmin
            ? [
                {
                  label: "Admin (staff only)",
                  icon: Shield,
                  tone: "slate" as const,
                  to: "/admin",
                },
              ]
            : []),
        ],
      },
    ];
  }, [currentStaff, isPlatformAdmin, shiftSummary, state.customers.length, state.staff.length]);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleGroups = useMemo(() => {
    if (!normalizedQuery) return groups;
    return groups
      .map((grp) => ({
        ...grp,
        items: grp.items.filter(
          (item) =>
            item.label.toLowerCase().includes(normalizedQuery) ||
            (item.sub ?? "").toLowerCase().includes(normalizedQuery) ||
            (item.statusLabel ?? "").toLowerCase().includes(normalizedQuery) ||
            grp.heading.toLowerCase().includes(normalizedQuery),
        ),
      }))
      .filter((grp) => grp.items.length > 0);
  }, [groups, normalizedQuery]);

  const columns = useMemo(
    () => packMoreGroupColumns(visibleGroups, columnCount, Boolean(normalizedQuery)),
    [visibleGroups, columnCount, normalizedQuery],
  );

  const gridClass =
    columns.length >= 2 ? "grid grid-cols-2 items-start gap-5" : "grid grid-cols-1 gap-5";

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="shop-title-fluid font-display font-bold text-foreground">More</h1>
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Filter tools & settings..."
          className="sm:w-72"
        />
      </div>

      {/* Shop Plan Header Card */}
      <button
        type="button"
        onClick={() => navigate({ to: "/billing" })}
        className="shop-navy-card flex w-full items-center justify-between gap-3.5 p-4 text-left sm:px-5 sm:py-4"
      >
        <div className="flex min-w-0 items-center gap-3.5">
          <ShopLogoBadge
            logoUrl={state.businessLogoUrl}
            name={state.shopName || "My Shop"}
            size="md"
            inverse
          />
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg font-bold text-white">
              {state.shopName || "My Shop"}
            </h2>
            <span className="mt-0.5 block truncate text-xs text-white/75">
              {state.planSlug === "all_access_trial"
                ? `All-Access trial · ${state.trialDaysLeft} days left`
                : state.planSlug === "inactive"
                  ? "All-Access · $20/mo per business"
                  : "All-Access · Active"}
              {state.staff.length > 0 ? ` · ${state.staff.length} staff` : ""}
              {unreadCount > 0 ? ` · ${unreadCount} unread` : ""}
            </span>
          </div>
        </div>
        <StatusPill tone="amber" className="whitespace-nowrap">
          Manage plan
        </StatusPill>
      </button>

      {/* Gap-Free Balanced Columns (1 col mobile, 2 cols tablet & desktop) */}
      {columns.length === 0 ? (
        <ShopEmptySearchState
          query={query}
          actionLabel="Show all tools"
          onAction={() => setQuery("")}
        />
      ) : (
        <div className={gridClass}>
          {columns.map((colGroups, colIdx) => (
            <div key={colIdx} className="flex min-w-0 flex-col gap-5">
              {colGroups.map((grp) => (
                <section key={grp.id} className="min-w-0 space-y-2">
                  <h2 className="px-1 font-display text-sm font-bold text-muted-foreground">
                    {grp.heading}
                  </h2>
                  <GroupCard>
                    {grp.items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <ListRow
                          key={item.label}
                          disabled={item.disabled}
                          onClick={
                            item.disabled
                              ? undefined
                              : () =>
                                  navigate({
                                    to: item.to as never,
                                  })
                          }
                          leading={
                            <IconTile tone={item.tone}>
                              <Icon className="size-5" />
                            </IconTile>
                          }
                          title={item.label}
                          subtitle={item.sub}
                          trailing={
                            item.statusLabel ? (
                              item.statusTone ? (
                                <StatusPill tone={item.statusTone}>{item.statusLabel}</StatusPill>
                              ) : (
                                <span className="whitespace-nowrap text-xs font-semibold text-warning">
                                  {item.statusLabel}
                                </span>
                              )
                            ) : undefined
                          }
                          showChevron={!item.disabled}
                          className={cn(columnCount >= 2 && "md:px-4 md:py-3")}
                        />
                      );
                    })}
                  </GroupCard>
                </section>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
