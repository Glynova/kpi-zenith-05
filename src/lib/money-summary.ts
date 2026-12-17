import { dateInTimeZone, DEFAULT_BUSINESS_TIMEZONE, isoDateKey } from "@/lib/date-range";
import type { ExpenseEntry, ShopBill, ShopCustomer, ShopSale } from "@/lib/shop-store";

export type MoneyMovementItem =
  | {
      key: string;
      kind: "sale";
      inflow: true;
      title: string;
      subtitle: string;
      amount: number;
      sortMs: number;
      sale: ShopSale;
    }
  | {
      key: string;
      kind: "expense";
      inflow: false;
      title: string;
      subtitle: string;
      amount: number;
      sortMs: number;
      expense: ExpenseEntry;
    }
  | {
      key: string;
      kind: "bill";
      inflow: false;
      title: string;
      subtitle: string;
      amount: number;
      sortMs: number;
      bill: ShopBill;
    };

export type MoneySummaryMetrics = {
  moneyInToday: number;
  moneyOutToday: number;
  owedToYou: number;
  owingCustomerCount: number;
  youOweSuppliers: number;
  unpaidBillCount: number;
  dueSoonOrLateBillCount: number;
};

export function formatMoneyDecimal(amount: number, currency = "₱"): string {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const formatted = safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (!currency) return formatted;
  if (/^[A-Z]{2,}$/.test(currency)) return `${currency} ${formatted}`;
  return `${currency}${formatted}`;
}

export function formatSaleMovementTitle(sale: ShopSale): string {
  if (!sale.items || sale.items.length === 0) {
    return sale.receiptNo ? `Sale ${sale.receiptNo}` : "Counter sale";
  }
  const visible = sale.items.slice(0, 2).map((line) => {
    const qty = Number(line.qty) || 1;
    return qty > 1 ? `${line.name} ×${qty}` : line.name;
  });
  const remaining = sale.items.length - visible.length;
  return remaining > 0 ? `${visible.join(", ")} +${remaining} more` : visible.join(", ");
}

function formatClockFromIso(iso: string | null | undefined, fallback = "Today"): string {
  if (!iso) return fallback;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return fallback;
  return new Date(parsed).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function resolveTimestampMs(iso: string | null | undefined, fallbackOrder: number): number {
  if (iso) {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallbackOrder;
}

export function computeMoneySummary({
  sales,
  expenses,
  bills,
  customers,
  timeZone,
  todayStr,
}: {
  sales: ShopSale[];
  expenses: ExpenseEntry[];
  bills: ShopBill[];
  customers: ShopCustomer[];
  timeZone?: string;
  todayStr?: string;
}): MoneySummaryMetrics {
  const tz =
    typeof timeZone === "string" && timeZone.trim() ? timeZone.trim() : DEFAULT_BUSINESS_TIMEZONE;
  const activeTodayStr = todayStr || dateInTimeZone(new Date(), tz);

  const moneyInToday = sales
    .filter((s) => s.status !== "Refunded" && isoDateKey(s.createdAt, tz) === activeTodayStr)
    .reduce((sum, s) => sum + s.total, 0);

  const expensesOutToday = expenses
    .filter((e) =>
      e.expenseDate
        ? isoDateKey(e.expenseDate, tz) === activeTodayStr
        : e.createdAt
          ? isoDateKey(e.createdAt, tz) === activeTodayStr
          : e.date.includes("Today"),
    )
    .reduce((sum, e) => sum + e.amount, 0);

  const billsOutToday = bills
    .filter(
      (b) => b.status === "Paid" && b.paidAt && isoDateKey(b.paidAt, tz) === activeTodayStr,
    )
    .reduce((sum, b) => sum + (b.netPayableAmount ?? b.amount), 0);

  const owingCustomers = customers.filter((c) => c.balanceOwed > 0);
  const owedToYou = owingCustomers.reduce((sum, c) => sum + c.balanceOwed, 0);

  const unpaidBills = bills.filter((b) => b.status !== "Paid");
  const youOweSuppliers = unpaidBills.reduce((sum, b) => sum + b.amount, 0);
  const dueSoonOrLateBillCount = unpaidBills.filter(
    (b) => b.status === "Due soon" || b.status === "Late",
  ).length;

  return {
    moneyInToday,
    moneyOutToday: expensesOutToday + billsOutToday,
    owedToYou,
    owingCustomerCount: owingCustomers.length,
    youOweSuppliers,
    unpaidBillCount: unpaidBills.length,
    dueSoonOrLateBillCount,
  };
}

export function computeCashFlowTotals({
  sales,
  expenses,
  bills,
}: {
  sales: ShopSale[];
  expenses: ExpenseEntry[];
  bills: ShopBill[];
}): { totalIn: number; totalOut: number; netBalance: number } {
  const totalIn = sales.filter((s) => s.status !== "Refunded").reduce((sum, s) => sum + s.total, 0);
  const expensesOut = expenses.reduce((sum, e) => sum + e.amount, 0);
  const billsOut = bills
    .filter((b) => b.status === "Paid" && b.paidAt)
    .reduce((sum, b) => sum + (b.netPayableAmount ?? b.amount), 0);
  const totalOut = expensesOut + billsOut;
  return { totalIn, totalOut, netBalance: totalIn - totalOut };
}

export function buildLatestMoneyMovements({
  sales,
  expenses,
  bills,
  limit = 6,
}: {
  sales: ShopSale[];
  expenses: ExpenseEntry[];
  bills: ShopBill[];
  limit?: number;
}): MoneyMovementItem[] {
  const sourceLimit = Math.max(20, limit);
  const saleItems: MoneyMovementItem[] = sales
    .filter((s) => s.status !== "Refunded")
    .slice(0, sourceLimit)
    .map((sale, idx) => {
      const timeText = sale.timeLabel || formatClockFromIso(sale.createdAt, "Sale");
      const sourceText =
        sale.method === "GCash"
          ? "E-wallet"
          : sale.method === "Card"
            ? "Card"
            : sale.method === "Split"
              ? "Split"
              : sale.method === "Pay later"
                ? "Pay later"
                : "Sale";
      return {
        key: `sale-${sale.id}`,
        kind: "sale",
        inflow: true,
        title: formatSaleMovementTitle(sale),
        subtitle: `${timeText} · ${sourceText}`,
        amount: sale.total,
        sortMs: resolveTimestampMs(sale.createdAt, 1_000_000 - idx),
        sale,
      };
    });

  const expenseItems: MoneyMovementItem[] = expenses.slice(0, sourceLimit).map((expense, idx) => {
    const timeText = expense.createdAt
      ? formatClockFromIso(expense.createdAt, expense.date)
      : expense.date || "Today";
    const categoryText = expense.category || expense.paidWith || "Expense";
    return {
      key: `expense-${expense.id}`,
      kind: "expense",
      inflow: false,
      title: expense.title,
      subtitle: `${timeText} · ${categoryText}`,
      amount: expense.amount,
      sortMs: resolveTimestampMs(expense.createdAt, 900_000 - idx),
      expense,
    };
  });

  const paidBillItems: MoneyMovementItem[] = bills
    .filter((b) => b.status === "Paid" && b.paidAt)
    .slice(0, sourceLimit)
    .map((bill, idx) => {
      const timeText = formatClockFromIso(bill.paidAt, bill.dueDate || "Today");
      return {
        key: `bill-${bill.id}`,
        kind: "bill",
        inflow: false,
        title: bill.supplierName,
        subtitle: `${timeText} · Supplier payment`,
        amount: bill.netPayableAmount ?? bill.amount,
        sortMs: resolveTimestampMs(bill.paidAt, 850_000 - idx),
        bill,
      };
    });

  return [...saleItems, ...expenseItems, ...paidBillItems]
    .sort((a, b) => b.sortMs - a.sortMs)
    .slice(0, limit);
}
