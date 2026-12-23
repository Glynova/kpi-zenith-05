import {
  Home,
  LayoutGrid,
  LayoutDashboard,
  Package,
  Tags,
  Users,
  Boxes,
  ClipboardList,
  ShoppingCart,
  FileText,
  Receipt,
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  BadgeDollarSign,
  UserCog,
  CalendarClock,
  BarChart3,
  Bell,
  LineChart,
  Settings,
  ScrollText,
  Palette,
  Ruler,
  Barcode,
  ArrowLeftRight,
  ClipboardCheck,
  ScanLine,
  Factory,
  Landmark,
  CreditCard,
  UsersRound,
  Store,
  Truck,
  Globe2,
  Calculator,
  type LucideIcon,
} from "lucide-react";

import type { FeatureKey } from "@/lib/business-config";

export type NavItem = {
  title: string;
  url: string;
  search?: Record<string, string>;
  icon: LucideIcon;
  feature?: FeatureKey;
  /** Extra words that should match in the command palette. */
  keywords?: string;
};

export type NavGroup = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** A group with a url is a direct link (no children). */
  url?: string;
  items: NavItem[];
};

/**
 * Seven top-level sections. Everything else is collapsed inside them so the
 * sidebar never shows more than a handful of entries at rest.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    url: "/dashboard",
    items: [],
  },
  {
    id: "sales",
    label: "Sales",
    icon: ShoppingCart,
    items: [
      {
        title: "Point of Sale",
        url: "/pos",
        icon: ScanLine,
        feature: "enable_pos",
        keywords: "till register checkout",
      },
      { title: "Sales", url: "/sales", icon: ShoppingCart, keywords: "orders quotes revenue" },
      { title: "Customers", url: "/customers", icon: Users, keywords: "clients buyers" },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    icon: Boxes,
    items: [
      { title: "Stock", url: "/stock", icon: Package, keywords: "items products catalog sku" },
      {
        title: "Item Groups",
        url: "/categories",
        icon: Tags,
        keywords: "categories groups setup",
      },
      { title: "Stock Movements", url: "/inventory", icon: Boxes, keywords: "ledger stock in out" },
      {
        title: "Stock Counts",
        url: "/stock-counts",
        icon: ClipboardCheck,
        feature: "enable_stock_counts",
      },
      {
        title: "Move Stock",
        url: "/transfers",
        icon: ArrowLeftRight,
        keywords: "transfers move stock business",
      },
      {
        title: "Purchase Orders",
        url: "/purchase-orders",
        icon: ClipboardList,
        keywords: "po purchasing receive",
      },
      {
        title: "Running Low",
        url: "/stock",
        search: { filter: "low" },
        icon: ClipboardList,
        keywords: "restock reorder low stock",
      },
      { title: "Wastage", url: "/wastage", icon: Boxes, keywords: "waste spoiled dropped expired" },
      { title: "Suppliers", url: "/suppliers", icon: Truck, keywords: "vendors sourcing" },
      { title: "Units", url: "/units", icon: Ruler, keywords: "uom measure" },
      {
        title: "Batches",
        url: "/batches",
        icon: Factory,
        feature: "track_batch",
        keywords: "lot expiry",
      },
      { title: "Serial Numbers", url: "/serials", icon: Barcode, feature: "track_serial" },
    ],
  },
  {
    id: "commerce",
    label: "Commerce",
    icon: Store,
    items: [
      {
        title: "Sales Channels",
        url: "/commerce/sales-channels",
        icon: Store,
        keywords: "shopify tiktok shopee lazada marketplace",
      },
      {
        title: "Supplier Hub",
        url: "/commerce/supplier-hub",
        icon: Truck,
        keywords: "cj aliexpress dropship supplier sourcing",
      },
      {
        title: "Online Storefront",
        url: "/commerce/storefront",
        icon: Globe2,
        keywords: "domain website ecommerce checkout",
      },
    ],
  },
  {
    id: "finance",
    label: "Finance",
    icon: Landmark,
    items: [
      { title: "Money", url: "/money", icon: Wallet, keywords: "summary inflows outflows" },
      { title: "Expenses", url: "/expenses", icon: Receipt, keywords: "costs spend" },
      {
        title: "Cash Flow",
        url: "/money",
        search: { view: "ledger" },
        icon: Wallet,
        keywords: "cash in out ledger",
      },
      {
        title: "Receivables",
        url: "/receivables",
        icon: ArrowDownLeft,
        keywords: "ar debtors owed aging overdue as of",
      },
      { title: "Payables", url: "/payables", icon: ArrowUpRight, keywords: "ap creditors bills" },
      {
        title: "Reports & Tax",
        url: "/tax",
        icon: Receipt,
        keywords: "reports tax daily close summary accountant books vat gst sales tax",
      },
      {
        title: "Daily Close & Cash Drawer",
        url: "/daily-close",
        icon: CalendarClock,
        keywords: "z reading x reading e-journal cash drawer open day end of day close",
      },
      {
        title: "Costing Calculator",
        url: "/costing-calculator",
        icon: Calculator,
        keywords: "margin markup break even pricing vat overhead marketplace pos",
      },
    ],
  },
  {
    id: "people",
    label: "People",
    icon: UsersRound,
    items: [
      { title: "Employees", url: "/employees", icon: UserCog, keywords: "staff team" },
      {
        title: "Time Clock",
        url: "/time-clock",
        icon: ScanLine,
        keywords: "time in time out employee id barcode scanner shift clock",
      },
      {
        title: "Employee Payslips",
        url: "/attendance",
        icon: BadgeDollarSign,
        keywords: "payslips payroll salary wages statutory sss philhealth pag-ibig bir tax",
      },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: BarChart3,
    items: [
      { title: "Reports", url: "/reports", icon: BarChart3, keywords: "statements export" },
      { title: "Analytics", url: "/analytics", icon: LineChart, keywords: "trends insights kpi" },
    ],
  },
  {
    id: "settings",
    label: "Settings",
    icon: Settings,
    items: [
      { title: "Settings", url: "/settings", icon: Settings, keywords: "preferences access team" },
      {
        title: "Billing",
        url: "/billing",
        icon: CreditCard,
        keywords: "subscription plan pro business promo code invoice upgrade payment checkout",
      },
      { title: "Notifications", url: "/notifications", icon: Bell, keywords: "alerts" },

      { title: "Audit Logs", url: "/audit-logs", icon: ScrollText, keywords: "history trail" },
    ],
  },
];

export type Crumb = { label: string; url?: string };

/** Breadcrumb trail for any pathname, e.g. /products -> Inventory / Products. */
export function crumbsFor(pathname: string): Crumb[] {
  for (const group of NAV_GROUPS) {
    if (group.url && pathname === group.url) return [{ label: group.label }];
    const item = group.items.find((i) => pathname === i.url);
    if (item) return [{ label: group.label }, { label: item.title, url: item.url }];
    const nested = group.items.find((i) => pathname.startsWith(`${i.url}/`));
    if (nested)
      return [
        { label: group.label },
        { label: nested.title, url: nested.url },
        { label: "Details" },
      ];
  }
  const tail = pathname.split("/").filter(Boolean).pop() ?? "";
  if (!tail) return [{ label: "Dashboard" }];
  return [{ label: tail.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) }];
}

/** Flat list of every navigable page (used by the command palette). */
export function flatNavItems(): (NavItem & { group: string })[] {
  return NAV_GROUPS.flatMap((g) =>
    g.url
      ? [{ title: g.label, url: g.url, icon: g.icon, group: g.label }]
      : g.items.map((i) => ({ ...i, group: g.label })),
  );
}

export type PrimarySidebarItem = {
  id: string;
  label: string;
  url: string;
  icon: LucideIcon;
  feature?: FeatureKey;
  matchPrefixes: string[];
};

export const PRIMARY_SIDEBAR_ITEMS: PrimarySidebarItem[] = [
  {
    id: "home",
    label: "Home",
    url: "/dashboard",
    icon: Home,
    matchPrefixes: ["/dashboard"],
  },
  {
    id: "sell",
    label: "Sell",
    url: "/pos",
    icon: ShoppingCart,
    matchPrefixes: [
      "/pos",
      "/sales",
      "/invoices",
      "/customers",
      "/tables",
      "/loyalty",
      "/gift-cards",
      "/promos",
      "/cashier-home",
    ],
  },
  {
    id: "stock",
    label: "Stock",
    url: "/stock",
    icon: Boxes,
    matchPrefixes: [
      "/stock",
      "/products",
      "/inventory",
      "/restock",
      "/wastage",
      "/stock-counts",
      "/transfers",
      "/purchase-orders",
      "/categories",
      "/suppliers",
      "/units",
      "/batches",
      "/serials",
      "/variants",
      "/recipes",
      "/print-labels",
      "/bulk-edit",
      "/supplier-returns",
    ],
  },
  {
    id: "commerce",
    label: "Commerce",
    url: "/commerce/sales-channels",
    icon: Store,
    matchPrefixes: ["/commerce"],
  },
  {
    id: "money",
    label: "Money",
    url: "/money",
    icon: Wallet,
    matchPrefixes: [
      "/money",
      "/expenses",
      "/cash-flow",
      "/receivables",
      "/payables",
      "/ar-aging",
      "/tax",
      "/daily-close",
      "/open-day",
      "/cash-drawer",
      "/customer-statement",
      "/costing-calculator",
    ],
  },
  {
    id: "reports",
    label: "Reports",
    url: "/reports",
    icon: BarChart3,
    matchPrefixes: ["/reports", "/analytics"],
  },
  {
    id: "more",
    label: "More",
    url: "/more",
    icon: LayoutGrid,
    matchPrefixes: [
      "/more",
      "/employees",
      "/time-clock",
      "/attendance",
      "/payroll",
      "/settings",
      "/billing",
      "/upgrade",
      "/notifications",
      "/audit-logs",
      "/backup",
      "/help",
      "/search",
      "/text-size",
      "/offline-queue",
    ],
  },
];

export type MoreTile = {
  title: string;
  subtitle: string;
  url: string;
  icon: LucideIcon;
  bgClass: string;
  fgClass: string;
  feature?: FeatureKey;
};

export const MORE_TILES: MoreTile[] = [
  {
    title: "Sales Channels",
    subtitle: "Marketplaces & sync",
    url: "/commerce/sales-channels",
    icon: Store,
    bgClass: "bg-primary/15",
    fgClass: "text-primary",
  },
  {
    title: "Supplier Hub",
    subtitle: "Dropship & sourcing",
    url: "/commerce/supplier-hub",
    icon: Truck,
    bgClass: "bg-sky-500/15",
    fgClass: "text-sky-600 dark:text-sky-400",
  },
  {
    title: "Online Storefront",
    subtitle: "Website & catalog",
    url: "/commerce/storefront",
    icon: Globe2,
    bgClass: "bg-indigo-500/15",
    fgClass: "text-indigo-600 dark:text-indigo-400",
  },
  {
    title: "Reports",
    subtitle: "Sales & profit",
    url: "/reports",
    icon: BarChart3,
    bgClass: "bg-emerald-500/15",
    fgClass: "text-emerald-600 dark:text-emerald-400",
  },
  {
    title: "Customers",
    subtitle: "Buyers & credit",
    url: "/customers",
    icon: Users,
    bgClass: "bg-blue-500/15",
    fgClass: "text-blue-600 dark:text-blue-400",
  },
  {
    title: "Invoices",
    subtitle: "Billing & quotes",
    url: "/invoices",
    icon: FileText,
    bgClass: "bg-violet-500/15",
    fgClass: "text-violet-600 dark:text-violet-400",
  },
  {
    title: "Reports & Tax",
    subtitle: "Daily close & books",
    url: "/tax",
    icon: Receipt,
    bgClass: "bg-amber-500/15",
    fgClass: "text-amber-600 dark:text-amber-400",
  },
  {
    title: "Employees",
    subtitle: "Staff & roles",
    url: "/employees",
    icon: UserCog,
    bgClass: "bg-cyan-500/15",
    fgClass: "text-cyan-600 dark:text-cyan-400",
  },
  {
    title: "Time Clock",
    subtitle: "ID & barcode shifts",
    url: "/time-clock",
    icon: ScanLine,
    bgClass: "bg-indigo-500/15",
    fgClass: "text-indigo-600 dark:text-indigo-400",
  },
  {
    title: "Payslips",
    subtitle: "Payroll & statutory",
    url: "/attendance",
    icon: BadgeDollarSign,
    bgClass: "bg-emerald-500/15",
    fgClass: "text-emerald-600 dark:text-emerald-400",
  },
  {
    title: "Store & Tax Setup",
    subtitle: "Profile, receipts & tax",
    url: "/settings",
    icon: Settings,
    bgClass: "bg-slate-500/15",
    fgClass: "text-slate-600 dark:text-slate-300",
  },
  {
    title: "All tools",
    subtitle: "Full directory",
    url: "/more",
    icon: LayoutGrid,
    bgClass: "bg-primary/15",
    fgClass: "text-primary",
  },
];
