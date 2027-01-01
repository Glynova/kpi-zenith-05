import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  ShoppingCart,
  Plus,
  Receipt,
  ArrowDownLeft,
  AlertTriangle,
  Users,
  Check,
  ChevronRight,
  Search,
  WifiOff,
  Store,
  Package,
  FileText,
  Truck,
  X,
  Clock,
  Compass,
} from "lucide-react";
import {
  BusinessSwitcherControl,
  GroupCard,
  IconTile,
  ListRow,
  PrimaryButton,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import {
  computeWeeklySalesSeries,
  DEFAULT_BUSINESS_TIMEZONE,
  isoDateKey,
  useBusinessDateKey,
} from "@/lib/date-range";
import { usePwa } from "@/lib/pwa";
import { useShopStore } from "@/lib/shop-store";
import { recentSearchesStorageKey } from "@/lib/tenant-isolation";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/_shell/dashboard")({
  component: HomeDashboardPage,
});

const QUICK_SEARCH_ROUTES = [
  {
    label: "Sell / POS",
    detail: "Open checkout counter",
    to: "/pos",
    keywords: "pos sell cart checkout",
  },
  {
    label: "Stock & products",
    detail: "Manage items and counts",
    to: "/stock",
    keywords: "stock products items inventory",
  },
  {
    label: "Add new item",
    detail: "Create a product or ingredient",
    to: "/stock/add",
    keywords: "add item product new",
  },
  {
    label: "Restock needed",
    detail: "Low stock items list",
    to: "/stock",
    search: { filter: "low" },
    keywords: "restock low alert",
  },
  {
    label: "Sales & receipts",
    detail: "Order history and refunds",
    to: "/sales",
    keywords: "sales receipts orders history",
  },
  {
    label: "Expenses",
    detail: "Record shop spending",
    to: "/expenses",
    keywords: "expenses spending costs",
  },
  {
    label: "Collect payments",
    detail: "Customer utang & balances",
    to: "/receivables",
    keywords: "receivables utang collect debt",
  },
  {
    label: "Customers",
    detail: "Directory & statements",
    to: "/customers",
    keywords: "customers directory points",
  },
  {
    label: "Invoices",
    detail: "Customer bills & payments",
    to: "/invoices",
    keywords: "invoices billing",
  },
  {
    label: "Suppliers",
    detail: "Vendors & purchase orders",
    to: "/suppliers",
    keywords: "suppliers vendors",
  },
  {
    label: "Reports & Z-Reading",
    detail: "Sales, tax & margin reports",
    to: "/reports",
    keywords: "reports z reading analytics vat tax",
  },
  {
    label: "Cash drawer",
    detail: "Open day & cash in/out",
    to: "/daily-close",
    search: { tab: "cash" },
    keywords: "cash drawer open close day",
  },
  {
    label: "Promos & discounts",
    detail: "Promotional rules",
    to: "/promos",
    keywords: "promos discounts coupons",
  },
  {
    label: "Loyalty & points",
    detail: "Customer rewards program",
    to: "/loyalty",
    keywords: "loyalty points rewards",
  },
  {
    label: "Gift cards",
    detail: "Issue & redeem gift cards",
    to: "/gift-cards",
    keywords: "gift cards voucher",
  },
  {
    label: "Tables",
    detail: "Dine-in table layout",
    to: "/tables",
    keywords: "tables dine in restaurant",
  },
  {
    label: "Settings",
    detail: "Logo, receipt & printer",
    to: "/settings",
    keywords: "settings logo receipt printer account",
  },
];

function readRecentHomeSearches(businessId?: string | null): string[] {
  if (typeof window === "undefined" || !businessId) return [];
  try {
    const raw = window.localStorage.getItem(recentSearchesStorageKey(businessId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

function greetingForHour() {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function HomeDashboardPage() {
  const navigate = useNavigate();
  const { state, loading, t, formatPhp, saveShopSettings } = useShopStore();
  const { isOnline } = usePwa();
  const [greeting, setGreeting] = useState("Hello");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [tourDismissed, setTourDismissed] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTourDismissed(false);
  }, [state.businessId]);

  const showTourBanner =
    Boolean(state.businessId) &&
    state.onboardingCompleted &&
    !state.tourCompleted &&
    !tourDismissed;

  const dismissTourBanner = () => {
    setTourDismissed(true);
    void saveShopSettings({ tourCompleted: true }).catch(() => {});
  };

  useEffect(() => {
    setRecentSearches(readRecentHomeSearches(state.businessId));
    setSearchOpen(false);
    setSearchQuery("");
  }, [state.businessId]);

  useEffect(() => {
    setGreeting(greetingForHour());
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [searchOpen]);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const inlineResults = useMemo(() => {
    if (!trimmedQuery) {
      return {
        items: [],
        customers: [],
        sales: [],
        invoices: [],
        suppliers: [],
        pages: [],
      };
    }

    const items = state.items
      .filter(
        (i) =>
          i.name.toLowerCase().includes(trimmedQuery) ||
          i.category.toLowerCase().includes(trimmedQuery) ||
          i.barcode.toLowerCase().includes(trimmedQuery) ||
          (i.sku ?? "").toLowerCase().includes(trimmedQuery),
      )
      .slice(0, 5);

    const customers = state.customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(trimmedQuery) ||
          c.phone.toLowerCase().includes(trimmedQuery) ||
          c.email.toLowerCase().includes(trimmedQuery),
      )
      .slice(0, 4);

    const sales = state.sales
      .filter(
        (s) =>
          s.receiptNo.toLowerCase().includes(trimmedQuery) ||
          s.customerName.toLowerCase().includes(trimmedQuery) ||
          s.method.toLowerCase().includes(trimmedQuery) ||
          s.items.some((l) => l.name.toLowerCase().includes(trimmedQuery)),
      )
      .slice(0, 4);

    const invoices = state.invoices
      .filter(
        (inv) =>
          inv.invoiceNumber.toLowerCase().includes(trimmedQuery) ||
          inv.customerName.toLowerCase().includes(trimmedQuery),
      )
      .slice(0, 4);

    const suppliers = state.suppliers
      .filter(
        (sup) =>
          sup.name.toLowerCase().includes(trimmedQuery) ||
          sup.contact.toLowerCase().includes(trimmedQuery) ||
          sup.phone.toLowerCase().includes(trimmedQuery),
      )
      .slice(0, 3);

    const pages = QUICK_SEARCH_ROUTES.filter(
      (p) =>
        p.label.toLowerCase().includes(trimmedQuery) ||
        p.detail.toLowerCase().includes(trimmedQuery) ||
        p.keywords.includes(trimmedQuery),
    ).slice(0, 4);

    return { items, customers, sales, invoices, suppliers, pages };
  }, [trimmedQuery, state.items, state.customers, state.sales, state.invoices, state.suppliers]);

  const inlineResultCount =
    inlineResults.items.length +
    inlineResults.customers.length +
    inlineResults.sales.length +
    inlineResults.invoices.length +
    inlineResults.suppliers.length +
    inlineResults.pages.length;

  function persistRecentTerm(term: string) {
    const clean = term.trim();
    if (!clean || !state.businessId) return;
    const next = [
      clean,
      ...recentSearches.filter((r) => r.toLowerCase() !== clean.toLowerCase()),
    ].slice(0, 5);
    setRecentSearches(next);
    try {
      window.localStorage.setItem(recentSearchesStorageKey(state.businessId), JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  const shopTimeZone = state.timezone || DEFAULT_BUSINESS_TIMEZONE;
  const todayStr = useBusinessDateKey(shopTimeZone);

  if (loading) {
    return <ShopLoadingState label="Loading your shop..." />;
  }

  if (!state.businessId) {
    return (
      <GroupCard className="mx-auto max-w-md space-y-4 p-7 text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
          <Store className="size-7" />
        </div>
        <h1 className="shop-title-fluid font-display font-bold text-foreground">
          Set up your shop
        </h1>
        <PrimaryButton onClick={() => navigate({ to: "/setup" })}>Create my shop</PrimaryButton>
      </GroupCard>
    );
  }

  const firstName = state.userName.split(" ")[0] || state.userEmail.split("@")[0] || "Owner";
  const unreadAlerts = state.notifications.filter((n) => n.unread).length;
  const queuedOfflineCount = state.sales.filter((s) => s.queuedOffline).length;
  const lowItems = state.items.filter((i) => i.stock <= i.lowStockAlert);
  const owingCustomers = state.customers.filter((c) => c.balanceOwed > 0);
  const totalOwed = owingCustomers.reduce((s, c) => s + c.balanceOwed, 0);

  const todaysCompletedSales = state.sales.filter(
    (s) => s.status !== "Refunded" && isoDateKey(s.createdAt, shopTimeZone) === todayStr,
  );
  const todaysSales = todaysCompletedSales.reduce((sum, s) => sum + s.total, 0);
  const weeklySales = computeWeeklySalesSeries(state.sales, {
    todayKey: todayStr,
    timeZone: shopTimeZone,
  });
  const maxBar = Math.max(...weeklySales.map((d) => d.amount), 1);
  const hasAnyWeeklySales = weeklySales.some((d) => d.amount > 0);

  const checklist = [
    { id: "shop", label: "Create your shop", done: !!state.businessId, to: "/setup" },
    { id: "item", label: "Add your first item", done: state.items.length > 0, to: "/stock/add" },
    { id: "sale", label: "Make your first sale", done: state.sales.length > 0, to: "/pos" },
    { id: "staff", label: "Invite a staff member", done: state.staff.length > 0, to: "/employees" },
  ];
  const doneCount = checklist.filter((c) => c.done).length;
  const showChecklist = doneCount < checklist.length;

  return (
    <div className="flex flex-col gap-5">
      {/* Unified Top Home Row: Business Switcher (left) + Search (right) */}
      <div ref={searchContainerRef} className="relative space-y-3">
        <div className="flex items-center justify-between gap-2.5">
          <BusinessSwitcherControl compactLabelOnMobile={searchOpen} />

          <div
            className={cn(
              "flex items-center justify-end gap-2",
              searchOpen ? "min-w-0 flex-1 sm:flex-none" : "shrink-0",
            )}
          >
            {(!isOnline || queuedOfflineCount > 0) && (
              <Link
                to="/offline-queue"
                title="View offline sales queue"
                aria-label="View offline sales queue"
                className={cn(
                  "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-2xl bg-amber-50 px-3 text-xs font-semibold text-amber-800 shadow-sm ring-1 ring-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/40",
                  searchOpen && "hidden sm:inline-flex",
                )}
              >
                <WifiOff className="size-4" />
                <span>{!isOnline ? "Offline" : `${queuedOfflineCount} queued`}</span>
              </Link>
            )}

            {/* Animated horizontally-expanding inline search pill */}
            <div
              className={cn(
                "flex h-11 items-center overflow-hidden rounded-2xl bg-card shadow-sm ring-1 transition-all duration-200 ease-out",
                searchOpen
                  ? "min-w-0 flex-1 pr-2.5 ring-2 ring-primary sm:w-72 sm:flex-none md:w-80 lg:w-96"
                  : "w-11 shrink-0 ring-border hover:bg-muted/60",
              )}
            >
              <button
                type="button"
                onClick={() => {
                  if (!searchOpen) {
                    setSearchOpen(true);
                  } else {
                    searchInputRef.current?.focus();
                  }
                }}
                aria-label={searchOpen ? "Search active" : "Search shop records"}
                aria-expanded={searchOpen}
                title="Search items, customers, sales, or sections"
                className="group grid size-11 shrink-0 place-items-center text-foreground focus:outline-none"
              >
                <Search
                  className={cn(
                    "size-5 transition-transform duration-200 ease-out",
                    searchOpen
                      ? "scale-105 text-primary"
                      : "group-hover:scale-110 group-hover:-rotate-12",
                  )}
                />
              </button>
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onFocus={() => setSearchOpen(true)}
                placeholder="Search items, customers, receipts..."
                aria-label="Search items, customers, receipts, or sections"
                className={cn(
                  "h-11 min-w-0 bg-transparent text-sm font-semibold text-foreground placeholder:text-muted-foreground transition-opacity duration-200 focus:outline-none",
                  searchOpen ? "flex-1 opacity-100" : "pointer-events-none w-0 opacity-0",
                )}
              />
              {searchOpen && (
                <button
                  type="button"
                  onClick={() => {
                    if (searchQuery) {
                      setSearchQuery("");
                      searchInputRef.current?.focus();
                    } else {
                      setSearchOpen(false);
                    }
                  }}
                  aria-label={searchQuery ? "Clear search" : "Close search"}
                  className="ml-1 grid size-7 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            <Link
              to="/notifications"
              aria-label="Notifications"
              title="Notifications"
              className="relative grid size-11 shrink-0 place-items-center rounded-2xl bg-card text-foreground shadow-sm ring-1 ring-border transition hover:bg-muted/60"
            >
              <Bell className="size-5" />
              {unreadAlerts > 0 && (
                <span className="absolute right-2.5 top-2.5 size-2.5 rounded-full bg-destructive ring-2 ring-card" />
              )}
            </Link>
          </div>
        </div>

        {/* Inline search results panel anchored beneath Unified Top Row (no redirect while searching) */}
        {searchOpen && (
          <GroupCard className="relative z-30 max-h-[65vh] overflow-y-auto border border-border/80 shadow-xl">
            {!trimmedQuery ? (
              <div className="space-y-3 p-4">
                {recentSearches.length > 0 ? (
                  <div className="space-y-2">
                    <span className="block text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                      Recent searches
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {recentSearches.map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => setSearchQuery(term)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-3 text-xs font-bold text-foreground hover:bg-secondary"
                        >
                          <Clock className="size-3 text-muted-foreground" />
                          {term}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : inlineResultCount === 0 ? (
              <div className="flex flex-col items-center space-y-2.5 p-5 text-center">
                <h3 className="font-display text-sm font-extrabold text-foreground">
                  No matches for &ldquo;{searchQuery.trim()}&rdquo;
                </h3>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate({ to: "/stock/add" })}
                    className="inline-flex h-9 items-center rounded-full bg-secondary px-4 text-xs font-bold text-primary hover:opacity-90"
                  >
                    + Add as new item
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-divider">
                {inlineResults.items.map((item) => (
                  <ListRow
                    key={`item-${item.id}`}
                    onClick={() => {
                      persistRecentTerm(searchQuery);
                      navigate({ to: "/products/$productId", params: { productId: item.id } });
                    }}
                    leading={
                      <IconTile tone={item.tone}>
                        <Package className="size-4.5" />
                      </IconTile>
                    }
                    title={item.name}
                    subtitle={`Item · ${item.category} · ${formatPhp(item.price)}`}
                    trailing={
                      <StatusPill tone={item.stock === 0 ? "red" : "green"}>
                        {item.stock} left
                      </StatusPill>
                    }
                    showChevron
                  />
                ))}

                {inlineResults.customers.map((c) => (
                  <ListRow
                    key={`cust-${c.id}`}
                    onClick={() => {
                      persistRecentTerm(searchQuery);
                      navigate({
                        to: "/customer-statement" as never,
                        search: { customerId: c.id } as never,
                      });
                    }}
                    leading={
                      <IconTile tone="blue" rounded="full">
                        {c.name.slice(0, 2).toUpperCase()}
                      </IconTile>
                    }
                    title={c.name}
                    subtitle={`Customer · ${c.phone || c.email || `Last visit ${c.lastVisit}`}`}
                    trailing={
                      c.balanceOwed > 0 ? (
                        <StatusPill tone="amber">Owes {formatPhp(c.balanceOwed)}</StatusPill>
                      ) : (
                        <StatusPill tone="green">Paid up</StatusPill>
                      )
                    }
                    showChevron
                  />
                ))}

                {inlineResults.sales.map((s) => (
                  <ListRow
                    key={`sale-${s.id}`}
                    onClick={() => {
                      persistRecentTerm(searchQuery);
                      navigate({ to: "/sales" });
                    }}
                    leading={
                      <IconTile tone="green">
                        <Receipt className="size-4.5" />
                      </IconTile>
                    }
                    title={`${s.receiptNo} · ${s.customerName}`}
                    subtitle={`Sale · ${s.timeLabel} · ${s.method}`}
                    trailing={
                      <span className="font-display text-sm font-extrabold tabular-nums">
                        {formatPhp(s.total)}
                      </span>
                    }
                    showChevron
                  />
                ))}

                {inlineResults.invoices.map((inv) => (
                  <ListRow
                    key={`inv-${inv.id}`}
                    onClick={() => {
                      persistRecentTerm(searchQuery);
                      navigate({ to: "/invoices" });
                    }}
                    leading={
                      <IconTile tone="violet">
                        <FileText className="size-4.5" />
                      </IconTile>
                    }
                    title={`${inv.invoiceNumber} · ${inv.customerName}`}
                    subtitle={`${inv.status === "Quotation" ? "Quotation" : "Invoice"} · ${inv.status} · Issued ${inv.issuedDate}`}
                    trailing={
                      <StatusPill
                        tone={
                          inv.status === "Paid"
                            ? "green"
                            : inv.status === "Void" || inv.status === "Quotation"
                              ? "slate"
                              : inv.status === "Late"
                                ? "red"
                                : "amber"
                        }
                      >
                        {formatPhp(inv.amount)}
                      </StatusPill>
                    }
                    showChevron
                  />
                ))}

                {inlineResults.suppliers.map((sup) => (
                  <ListRow
                    key={`sup-${sup.id}`}
                    onClick={() => {
                      persistRecentTerm(searchQuery);
                      navigate({ to: "/suppliers" });
                    }}
                    leading={
                      <IconTile tone="amber">
                        <Truck className="size-4.5" />
                      </IconTile>
                    }
                    title={sup.name}
                    subtitle={`Supplier · ${sup.phone || sup.contact || sup.lastOrder}`}
                    trailing={
                      sup.balanceOwed > 0 ? (
                        <StatusPill tone="amber">Owe {formatPhp(sup.balanceOwed)}</StatusPill>
                      ) : undefined
                    }
                    showChevron
                  />
                ))}

                {inlineResults.pages.map((pg) => (
                  <ListRow
                    key={`page-${pg.label}`}
                    onClick={() => {
                      persistRecentTerm(searchQuery);
                      navigate({
                        to: pg.to as never,
                        ...("search" in pg && pg.search ? { search: pg.search as never } : {}),
                      });
                    }}
                    leading={
                      <IconTile tone="slate">
                        <Compass className="size-4.5" />
                      </IconTile>
                    }
                    title={pg.label}
                    subtitle={`Section · ${pg.detail}`}
                    showChevron
                  />
                ))}
              </div>
            )}
          </GroupCard>
        )}
      </div>

      {/* Home Greeting & Shop Name Header */}
      <div className="min-w-0">
        <span className="block text-sm font-medium text-muted-foreground">
          {greeting}, {firstName}
        </span>
        <h1 className="shop-title-fluid hidden break-words font-display font-bold text-foreground md:block">
          {state.shopName || "My Shop"}
        </h1>
      </div>

      {/* Optional Quick Tour Banner for Newly Onboarded Shops */}
      {showTourBanner && (
        <div
          role="region"
          aria-label="Quick workspace tour"
          className="flex flex-col gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/12 text-primary">
              <Compass className="size-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground">Your shop is ready</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Take a quick 1-minute tour to learn POS, stock tracking, and daily reports.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:pl-2">
            <button
              type="button"
              onClick={() => void navigate({ to: "/tour" })}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center rounded-xl bg-primary px-4 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90 sm:flex-none"
            >
              Take a quick tour
            </button>
            <button
              type="button"
              onClick={dismissTourBanner}
              aria-label="Dismiss tour banner"
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-border bg-card px-3 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Tablet & Desktop 2-column / Mobile stacked responsive layout */}
      <div className="grid w-full min-w-0 gap-4 sm:gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-start xl:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)]">
        <div className="min-w-0 space-y-4 sm:space-y-5">
          {/* Deep Navy Today's sales Card */}
          <div className="shop-navy-card min-w-0 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <dl className="min-w-0">
                <dt className="text-sm font-medium text-white/75">{t.todaysSales}</dt>
                <dd className="shop-hero-fluid mt-1 font-display font-extrabold tabular-nums text-white">
                  {formatPhp(todaysSales)}
                </dd>
                {todaysCompletedSales.length > 0 && (
                  <dd className="mt-1 text-xs text-white/70">
                    {`${todaysCompletedSales.length} sale${todaysCompletedSales.length > 1 ? "s" : ""} today`}
                  </dd>
                )}
              </dl>
              {todaysCompletedSales.length > 0 && (
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[#ECFDF5]/15 px-3 py-1 text-xs font-semibold text-[#6EE7B7]">
                  Live
                </span>
              )}
            </div>

            {hasAnyWeeklySales && (
              <div className="mt-6 grid grid-cols-7 items-end gap-2 pt-2">
                {weeklySales.map((bar, idx) => {
                  const pct =
                    bar.amount > 0 ? Math.max(18, Math.round((bar.amount / maxBar) * 100)) : 8;
                  const isToday = idx === weeklySales.length - 1;
                  return (
                    <div key={`${bar.day}-${idx}`} className="flex flex-col items-center gap-1.5">
                      <div className="flex h-20 w-full items-end">
                        <div
                          className={cn(
                            "w-full rounded-t-[6px] transition-all",
                            isToday ? "bg-gold" : "bg-white/25",
                          )}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span className="text-xs font-medium text-white/70">{bar.day}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4 Quick Action Tiles */}
          <div className="grid grid-cols-4 items-stretch gap-2 sm:gap-3">
            {[
              {
                label: t.sell,
                icon: ShoppingCart,
                tone: "bg-primary text-white shadow-xs",
                to: "/pos",
              },
              {
                label: t.addItem,
                icon: Plus,
                tone: "bg-emerald-600 text-white shadow-xs",
                to: "/stock/add",
              },
              {
                label: t.expense,
                icon: Receipt,
                tone: "bg-amber-500 text-white shadow-xs",
                to: "/expenses",
              },
              {
                label: t.getPaid,
                icon: ArrowDownLeft,
                tone: "bg-purple-600 text-white shadow-xs",
                to: "/receivables",
              },
            ].map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.label}
                  type="button"
                  onClick={() => navigate({ to: act.to as never })}
                  className="shop-card-interactive flex h-full min-w-0 flex-col items-center justify-center gap-1.5 px-1.5 py-2.5 text-center sm:gap-2 sm:px-2 sm:py-3.5"
                >
                  <span
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-xl sm:size-10 sm:rounded-2xl",
                      act.tone,
                    )}
                  >
                    <Icon className="size-4 stroke-[2.5] sm:size-[18px]" />
                  </span>
                  <span className="w-full break-words text-xs font-bold leading-tight text-foreground sm:text-xs">
                    {act.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Setup progress checklist for users who haven't completed all steps */}
          {showChecklist && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="shop-section-fluid font-display font-bold text-foreground">
                  Get your shop ready
                </h2>
                <StatusPill tone="blue">
                  {doneCount} of {checklist.length} done
                </StatusPill>
              </div>
              <GroupCard>
                {checklist.map((step) => (
                  <ListRow
                    key={step.id}
                    onClick={() => navigate({ to: step.to as never })}
                    leading={
                      <span
                        className={cn(
                          "grid size-9 place-items-center rounded-full text-sm font-bold",
                          step.done
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {step.done ? <Check className="size-4" /> : "•"}
                      </span>
                    }
                    title={step.label}
                    subtitle={step.done ? "Done" : undefined}
                    showChevron={!step.done}
                  />
                ))}
              </GroupCard>
            </div>
          )}
        </div>

        {/* Right Column: Needs your attention + Recent sales */}
        <div className="min-w-0 space-y-4 sm:space-y-5">
          <div className="space-y-2.5">
            <h2 className="shop-section-fluid font-display font-bold text-foreground">
              {t.needsAttention}
            </h2>
            <GroupCard>
              <ListRow
                onClick={() => navigate({ to: "/stock", search: { filter: "low" } })}
                leading={
                  <IconTile tone="amber">
                    <AlertTriangle className="size-5" />
                  </IconTile>
                }
                title={`${lowItems.length} item${lowItems.length === 1 ? "" : "s"} running low`}
                subtitle={
                  lowItems[0] ? `${lowItems[0].name} has only ${lowItems[0].stock} left` : undefined
                }
                trailing={<StatusPill tone="amber">Check</StatusPill>}
                showChevron
              />
              <ListRow
                onClick={() => navigate({ to: "/receivables" })}
                leading={
                  <IconTile tone="blue">
                    <Users className="size-5" />
                  </IconTile>
                }
                title={`${owingCustomers.length} customer${owingCustomers.length === 1 ? "" : "s"} owe you`}
                subtitle={`${formatPhp(totalOwed)} waiting to collect`}
                trailing={<StatusPill tone="blue">Collect</StatusPill>}
                showChevron
              />
            </GroupCard>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="shop-section-fluid font-display font-bold text-foreground">
                {t.recentSales}
              </h2>
              <Link
                to="/sales"
                className="inline-flex shrink-0 items-center gap-0.5 text-sm font-semibold text-primary dark:text-blue-400"
              >
                See all <ChevronRight className="size-4" />
              </Link>
            </div>
            <GroupCard>
              {state.sales.length === 0 ? (
                <div className="flex flex-col items-center p-6 text-center">
                  <h3 className="font-display text-base font-bold text-foreground">No sales yet</h3>
                </div>
              ) : (
                state.sales.slice(0, 4).map((sale) => (
                  <ListRow
                    key={sale.id}
                    onClick={() => navigate({ to: "/sales" })}
                    leading={
                      <IconTile tone="green" rounded="full">
                        {(sale.receiptNo.replace("#", "").split("-").pop() ?? sale.receiptNo).slice(
                          -4,
                        )}
                      </IconTile>
                    }
                    title={`${sale.items[0]?.name ?? "Sale"}${
                      sale.items.length > 1 ? ` + ${sale.items.length - 1} more` : ""
                    }`}
                    subtitle={`${sale.timeLabel} · ${sale.method}`}
                    trailing={
                      <span className="font-display text-[15px] font-bold tabular-nums text-foreground">
                        {formatPhp(sale.total)}
                      </span>
                    }
                  />
                ))
              )}
            </GroupCard>
          </div>
        </div>
      </div>
    </div>
  );
}
