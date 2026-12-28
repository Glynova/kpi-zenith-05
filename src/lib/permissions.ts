export type AppRole =
  | "owner"
  | "admin"
  | "manager"
  | "accountant"
  | "hr"
  | "cashier"
  | "inventory_staff"
  | "warehouse_staff"
  | "employee"
  | "auditor";

export type Section =
  "overview" | "catalog" | "operations" | "commerce" | "finance" | "people" | "system";

/** Route -> section it belongs to. */
export const ROUTE_SECTION: Record<string, Section> = {
  "/dashboard": "overview",
  "/analytics": "overview",
  "/reports": "overview",
  "/products": "catalog",
  "/categories": "catalog",
  "/suppliers": "catalog",
  "/customers": "catalog",

  "/variants": "catalog",
  "/batches": "catalog",
  "/serials": "catalog",
  "/units": "catalog",
  "/inventory/master-data": "catalog",
  "/commerce": "commerce",
  "/stock": "operations",
  "/stock/add": "catalog",
  "/recipes": "operations",
  "/print-labels": "catalog",
  "/barcode-generator": "catalog",
  "/bulk-edit": "catalog",
  "/supplier-returns": "operations",
  "/inventory": "operations",
  "/restock": "operations",
  "/wastage": "operations",
  "/stock-counts": "operations",
  "/transfers": "operations",
  "/purchase-orders": "operations",
  "/pos": "operations",
  "/cashier-home": "operations",
  "/tables": "operations",
  "/loyalty": "operations",
  "/gift-cards": "operations",
  "/promos": "operations",
  "/open-day": "operations",
  "/cash-drawer": "operations",
  "/offline-queue": "operations",
  "/registers": "operations",
  "/sales-analytics": "overview",
  "/sales": "operations",
  "/invoices": "operations",
  "/money": "finance",
  "/expenses": "finance",
  "/cash-flow": "finance",
  "/receivables": "finance",
  "/customer-statement": "finance",
  "/payables": "finance",
  "/ar-aging": "finance",
  "/tax": "finance",
  "/costing-calculator": "finance",
  "/daily-close": "operations",
  "/employees": "people",
  "/attendance": "people",
  "/payroll": "people",
  "/time-clock": "system",
  "/more": "system",
  "/search": "overview",
  "/help": "system",
  "/text-size": "system",
  "/backup": "system",
  "/notifications": "system",
  "/audit-logs": "system",
  "/gmail": "system",
  "/settings": "system",
  "/billing": "system",
  "/upgrade": "system",
  "/platform-billing": "system",
};

/** Sections each role may open. "system" (notifications/settings) is open to everyone. */
const ROLE_SECTIONS: Record<AppRole, Section[]> = {
  owner: ["overview", "catalog", "operations", "commerce", "finance", "people", "system"],
  admin: ["overview", "catalog", "operations", "commerce", "finance", "people", "system"],
  manager: ["overview", "operations", "commerce", "people", "system"],
  accountant: ["overview", "finance", "system"],
  hr: ["people", "system"],
  inventory_staff: ["catalog", "system"],
  warehouse_staff: ["catalog", "operations", "system"],
  cashier: [],
  employee: ["overview", "system"],
  auditor: ["overview", "system"],
};

/** Individual routes granted beyond a role's sections. */
const ROLE_EXTRA_ROUTES: Partial<Record<AppRole, string[]>> = {
  // Encoders may open Stock and raise purchase orders for owner approval.
  inventory_staff: ["/purchase-orders", "/stock"],
  // Accountants may review Time History & Payslips and manage payslip pay adjustments.
  accountant: ["/attendance", "/payroll"],
  // Managers may run unit costing, break-even, and channel margin simulations.
  manager: ["/costing-calculator"],
  // Cashier staff are confined strictly to Cashier Home and front-counter operations.
  cashier: ["/cashier-home", "/pos", "/tables", "/time-clock"],
};

/** Routes only these roles may open, regardless of section access. */
const ROUTE_ROLE_LOCK: Record<string, AppRole[]> = {
  "/audit-logs": ["owner", "admin", "auditor"],
  // Subscription and payment details stay with the business owners/admins.
  "/billing": ["owner", "admin"],
  "/upgrade": ["owner", "admin"],
  "/platform-billing": ["owner", "admin"],
};

function normalizePath(url: string): string {
  const clean = url.split("?")[0]?.split("#")[0] ?? url;
  if (clean.length > 1 && clean.endsWith("/")) return clean.slice(0, -1);
  return clean;
}

function matchLongestRoute<T>(map: Record<string, T>, path: string): string | undefined {
  if (Object.prototype.hasOwnProperty.call(map, path)) return path;
  return Object.keys(map)
    .filter((route) => path.startsWith(`${route}/`))
    .sort((a, b) => b.length - a.length)[0];
}

export function canAccessRoute(role: AppRole | null, url: string): boolean {
  if (!role) return false;
  const path = normalizePath(url);
  const lockKey = matchLongestRoute(ROUTE_ROLE_LOCK, path);
  if (lockKey && !ROUTE_ROLE_LOCK[lockKey].includes(role)) return false;
  const extraRoutes = ROLE_EXTRA_ROUTES[role];
  if (extraRoutes?.some((route) => path === route || path.startsWith(`${route}/`))) return true;
  const sectionKey = matchLongestRoute(ROUTE_SECTION, path);
  if (!sectionKey) return false;
  return ROLE_SECTIONS[role].includes(ROUTE_SECTION[sectionKey]);
}

export function canApprovePurchaseOrders(role: AppRole | null): boolean {
  return role === "owner" || role === "admin" || role === "manager";
}

export function canManageTaxSettings(role: AppRole | null): boolean {
  return role === "owner" || role === "admin" || role === "accountant";
}

export function canViewTimeHistoryAndPayslips(role: AppRole | null): boolean {
  return (
    role === "owner" ||
    role === "admin" ||
    role === "manager" ||
    role === "hr" ||
    role === "accountant"
  );
}

export function canAdjustShiftOvertime(role: AppRole | null): boolean {
  return role === "owner" || role === "admin" || role === "manager" || role === "hr";
}

export function canManageTimeClockShifts(role: AppRole | null): boolean {
  return role === "owner" || role === "admin" || role === "manager" || role === "hr";
}

export function canAdjustPayslipPay(role: AppRole | null): boolean {
  return (
    role === "owner" ||
    role === "admin" ||
    role === "manager" ||
    role === "hr" ||
    role === "accountant"
  );
}

export function canConfirmPayrollPayout(role: AppRole | null): boolean {
  return (
    role === "owner" ||
    role === "admin" ||
    role === "manager" ||
    role === "hr" ||
    role === "accountant"
  );
}

export const APPROVAL_STATUSES = [
  "approved",
  "sent",
  "ordered",
  "partially_received",
  "received",
  "closed",
  "completed",
];

export const ROLE_OPTIONS: { value: AppRole; label: string; description: string }[] = [
  { value: "admin", label: "Admin", description: "Full access except business ownership" },
  {
    value: "manager",
    label: "Supervisor / Manager",
    description: "Overview, operations and people",
  },
  {
    value: "accountant",
    label: "Accountant / Bookkeeper",
    description: "Overview and finance modules",
  },
  { value: "hr", label: "HR", description: "People modules only (employees, attendance, payroll)" },
  {
    value: "inventory_staff",
    label: "Encoder / Inventory",
    description: "Catalog modules and can raise purchase orders for approval",
  },
  { value: "warehouse_staff", label: "Warehouse Staff", description: "Catalog and operations" },
  { value: "cashier", label: "Cashier", description: "Cashier Home, POS, Tables, and Time Clock" },
  { value: "employee", label: "Employee", description: "Overview only" },
  { value: "auditor", label: "Auditor", description: "Read-only business performance" },
];

export const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  ...Object.fromEntries(ROLE_OPTIONS.map((r) => [r.value, r.label])),
};
