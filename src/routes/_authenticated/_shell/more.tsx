import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  Users,
  Truck,
  BarChart3,
  LineChart,
  UserCog,
  CalendarClock,
  Receipt,
  Globe2,
  Bell,
  ScrollText,
  CreditCard,
  Settings,
  ChefHat,
  ClipboardCheck,
  FileText,
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  Tags,
  Ruler,
  Trash2,
  Clock,
  Shield,
  Handshake,
  Sparkles,
  Gift,
  Star,
  Percent,
  UtensilsCrossed,
  Unlock,
  Coins,
  RotateCcw,
  Printer,
  CheckSquare,
  Search,
  HelpCircle,
  Type,
  Download,
  MonitorSmartphone,
} from "lucide-react";

import { GroupCard, IconTile, ListRow, StatusPill } from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";
import { useAdminSession } from "@/lib/use-admin-session";

export const Route = createFileRoute("/_authenticated/_shell/more")({
  component: MoreDirectoryPage,
});

function MoreDirectoryPage() {
  const navigate = useNavigate();
  const { state } = useShopStore();
  const { isPlatformAdmin } = useAdminSession();
  const unreadCount = state.notifications.filter((n) => n.unread).length;
  const categorySummary =
    state.categories.length > 0
      ? state.categories
          .slice(0, 3)
          .map((c) => c.name)
          .join(", ")
      : "No item groups yet";
  const unitSummary =
    state.units.length > 0
      ? state.units
          .slice(0, 3)
          .map((u) => u.short)
          .join(", ")
      : "Pieces, boxes, packs";

  const groups = [
    {
      heading: "Sales & register",
      items: [
        {
          label: "Cashier home",
          sub: "Focused counter view",
          icon: MonitorSmartphone,
          tone: "blue" as const,
          to: "/cashier-home",
        },
        {
          label: "Sell & register",
          sub: state.cashDrawerOpen ? "Register is open" : "Open till & start selling",
          icon: Unlock,
          tone: "green" as const,
          to: "/pos",
        },
        {
          label: "Cash drawer & close",
          sub: "Cash in / out & Z-reading",
          icon: Coins,
          tone: "blue" as const,
          to: "/daily-close",
          search: { tab: "cash" },
        },
        {
          label: "Tables",
          sub: `${state.tables.filter((t) => t.status !== "Free").length} busy · ${state.tables.length} total`,
          icon: UtensilsCrossed,
          tone: "amber" as const,
          to: "/tables",
        },
        {
          label: "Invoices",
          sub: `${state.invoices.length} sent`,
          icon: FileText,
          tone: "violet" as const,
          to: "/invoices",
        },
        {
          label: "Online selling",
          sub: "Marketplaces & storefront",
          icon: Globe2,
          tone: "pink" as const,
          to: "/commerce/sales-channels",
        },
      ],
    },
    {
      heading: "Customers & marketing",
      items: [
        {
          label: "Customers",
          sub: `${state.customers.length} saved`,
          icon: Users,
          tone: "blue" as const,
          to: "/customers",
        },
        {
          label: "Loyalty & rewards",
          sub: "Points & regulars",
          icon: Star,
          tone: "amber" as const,
          to: "/loyalty",
        },
        {
          label: "Gift cards",
          sub: "Issue & redeem cards",
          icon: Gift,
          tone: "pink" as const,
          to: "/gift-cards",
        },
        {
          label: "Promos",
          sub: "Automatic deals",
          icon: Percent,
          tone: "green" as const,
          to: "/promos",
        },
      ],
    },
    {
      heading: "Stock & inventory",
      items: [
        {
          label: "Count stock",
          sub: "Shelf check",
          icon: ClipboardCheck,
          tone: "blue" as const,
          to: "/stock-counts",
        },
        {
          label: "Expiring soon",
          sub: "Check dates",
          icon: Clock,
          tone: "amber" as const,
          to: "/batches",
        },
        {
          label: "Lost or spoiled",
          sub: "Record loss",
          icon: Trash2,
          tone: "red" as const,
          to: "/wastage",
        },
        {
          label: "Made-from items",
          sub: `${state.recipes.length} recipes in stock`,
          icon: ChefHat,
          tone: "amber" as const,
          to: "/stock",
        },
        {
          label: "Item groups",
          sub: categorySummary,
          icon: Tags,
          tone: "pink" as const,
          to: "/categories",
        },
        {
          label: "Ways to sell",
          sub: unitSummary,
          icon: Ruler,
          tone: "blue" as const,
          to: "/units",
        },
        {
          label: "Print labels",
          sub: "Shelf price tags",
          icon: Printer,
          tone: "blue" as const,
          to: "/print-labels",
        },
        {
          label: "Bulk edit",
          sub: "Update prices or groups",
          icon: CheckSquare,
          tone: "violet" as const,
          to: "/bulk-edit",
        },
      ],
    },
    {
      heading: "Suppliers & purchasing",
      items: [
        {
          label: "Suppliers",
          sub: `${state.suppliers.length} companies`,
          icon: Truck,
          tone: "amber" as const,
          to: "/suppliers",
        },
        {
          label: "Orders to suppliers",
          sub: `${state.purchaseOrders.length} orders`,
          icon: Truck,
          tone: "green" as const,
          to: "/purchase-orders",
        },
        {
          label: "Supplier returns",
          sub: "Send goods back & credits",
          icon: RotateCcw,
          tone: "amber" as const,
          to: "/supplier-returns",
        },
      ],
    },
    {
      heading: "Money & tax",
      items: [
        {
          label: "Owed to you",
          sub: "Collect customer tabs",
          icon: ArrowDownLeft,
          tone: "amber" as const,
          to: "/receivables",
        },
        {
          label: "Bills to pay",
          sub: "Supplier & rent",
          icon: ArrowUpRight,
          tone: "red" as const,
          to: "/payables",
        },
        {
          label: "Cash flow",
          sub: "In & out",
          icon: Wallet,
          tone: "green" as const,
          to: "/money",
          search: { view: "ledger" },
        },
        {
          label: "Receipts and tax",
          sub: "Close day & BIR",
          icon: Receipt,
          tone: "amber" as const,
          to: "/tax",
        },
      ],
    },
    {
      heading: "Reports & insights",
      items: [
        {
          label: "Reports",
          sub: "Sales & profit",
          icon: BarChart3,
          tone: "green" as const,
          to: "/reports",
        },
        {
          label: "Insights",
          sub: "Best hours & items",
          icon: LineChart,
          tone: "violet" as const,
          to: "/analytics",
        },
        {
          label: "Activity",
          sub: "Who did what",
          icon: ScrollText,
          tone: "slate" as const,
          to: "/audit-logs",
        },
      ],
    },
    {
      heading: "Team & payroll",
      items: [
        {
          label: "Staff",
          sub: `${state.staff.length} people`,
          icon: UserCog,
          tone: "blue" as const,
          to: "/employees",
        },
        {
          label: "Time and pay",
          sub: "Shifts & payroll",
          icon: CalendarClock,
          tone: "green" as const,
          to: "/attendance",
        },
      ],
    },
    {
      heading: "Shop & account",
      items: [
        {
          label: "Search all",
          sub: "Items, customers & receipts",
          icon: Search,
          tone: "slate" as const,
          to: "/search",
        },
        {
          label: "Notifications",
          sub: `${unreadCount} unread`,
          icon: Bell,
          tone: "blue" as const,
          to: "/notifications",
        },
        {
          label: "Plan and billing",
          sub:
            state.planSlug === "all_access_trial"
              ? `All-Access trial · ${state.trialDaysLeft}d left`
              : state.planSlug === "inactive"
                ? "Activate All-Access ($20/mo)"
                : "All-Access active",
          icon: CreditCard,
          tone: "amber" as const,
          to: "/billing",
        },
        {
          label: "Settings",
          sub: "Printer, TIN, text size",
          icon: Settings,
          tone: "blue" as const,
          to: "/settings",
        },
        {
          label: "Text size & simple mode",
          sub: "Bigger words & fewer tabs",
          icon: Type,
          tone: "violet" as const,
          to: "/text-size",
        },
        {
          label: "Back up & export",
          sub: "JSON & Excel CSV copies",
          icon: Download,
          tone: "green" as const,
          to: "/backup",
        },
        {
          label: "Help center",
          sub: "Plain-language guides",
          icon: HelpCircle,
          tone: "blue" as const,
          to: "/help",
        },
        {
          label: "Website preview",
          sub: "Public overview",
          icon: Sparkles,
          tone: "green" as const,
          to: "/website",
        },
        {
          label: "Partner program",
          sub: "Earn referrals",
          icon: Handshake,
          tone: "violet" as const,
          to: "/affiliate",
        },
        ...(isPlatformAdmin
          ? [
              {
                label: "Admin (staff only)",
                sub: "Platform console",
                icon: Shield,
                tone: "slate" as const,
                to: "/admin",
              },
            ]
          : []),
      ],
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="shop-title-fluid font-display font-bold text-foreground">More</h1>
      </div>

      {/* Shop Plan Header Card */}
      <button
        type="button"
        onClick={() => navigate({ to: "/billing" })}
        className="shop-navy-card flex w-full items-center justify-between gap-3 p-5 text-left"
      >
        <div className="min-w-0">
          <h2 className="truncate font-display text-lg font-bold text-white">
            {state.shopName || "My Shop"}
          </h2>
          <span className="mt-0.5 block text-xs text-white/75">
            {state.planSlug === "all_access_trial"
              ? `All-Access trial · ${state.trialDaysLeft} days left`
              : state.planSlug === "inactive"
                ? "All-Access · $20/mo per business"
                : "All-Access · Active"}
          </span>
        </div>
        <StatusPill tone="amber">Manage plan</StatusPill>
      </button>

      {/* Balanced 2-Column Grouped Board Cards */}
      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        {groups.map((grp) => (
          <div key={grp.heading} className="min-w-0 space-y-2">
            <h2 className="px-1 font-display text-sm font-bold text-muted-foreground">
              {grp.heading}
            </h2>
            <GroupCard>
              {grp.items.map((item) => {
                const Icon = item.icon;
                return (
                  <ListRow
                    key={item.label}
                    onClick={() =>
                      navigate({
                        to: item.to as never,
                        ...("search" in item && item.search
                          ? { search: item.search as never }
                          : {}),
                      })
                    }
                    leading={
                      <IconTile tone={item.tone}>
                        <Icon className="size-5" />
                      </IconTile>
                    }
                    title={item.label}
                    subtitle={item.sub}
                    showChevron
                  />
                );
              })}
            </GroupCard>
          </div>
        ))}
      </div>
    </div>
  );
}
