import { describe, expect, it } from "vitest";
import { DEFAULT_FINANCE_CARDS, deriveCardBalances } from "@/lib/money-projection";
import {
  buildLatestMoneyMovements,
  computeCashFlowTotals,
  computeMoneySummary,
  formatMoneyDecimal,
  formatSaleMovementTitle,
} from "@/lib/money-summary";
import type { ExpenseEntry, ShopBill, ShopCustomer, ShopSale } from "@/lib/shop-store";

const baseSale = (overrides: Partial<ShopSale> = {}): ShopSale => ({
  id: "sale-1",
  receiptNo: "OR-0001",
  createdAt: "2026-12-12T10:42:00.000Z",
  timeLabel: "10:42 AM",
  customerName: "Walk-in",
  cashierName: "Owner",
  method: "Cash",
  items: [
    { itemId: "i1", name: "Iced Latte", qty: 2, price: 120 },
    { itemId: "i2", name: "Croissant", qty: 1, price: 95 },
  ],
  subtotal: 335,
  discountAmount: 0,
  total: 335,
  status: "Paid",
  ...overrides,
});

const baseExpense = (overrides: Partial<ExpenseEntry> = {}): ExpenseEntry => ({
  id: "exp-1",
  title: "Bean Supply Co.",
  category: "Supplier payment",
  amount: 2400,
  paidWith: "Cash",
  date: "Today",
  createdAt: "2026-12-12T09:10:00.000Z",
  ...overrides,
});

const baseBill = (overrides: Partial<ShopBill> = {}): ShopBill => ({
  id: "bill-1",
  supplierName: "Dairy Fresh Co.",
  category: "Supplies",
  dueDate: "Fri",
  amount: 4800,
  status: "Due soon",
  ...overrides,
});

const baseCustomer = (overrides: Partial<ShopCustomer> = {}): ShopCustomer => ({
  id: "cust-1",
  name: "Maria Santos",
  phone: "09171234567",
  email: "",
  lastVisit: "Today",
  balanceOwed: 12300,
  daysOverdue: 5,
  ...overrides,
});

describe("money-summary helpers", () => {
  it("formats decimal currency amounts cleanly", () => {
    expect(formatMoneyDecimal(335, "₱")).toBe("₱335.00");
    expect(formatMoneyDecimal(2400, "₱")).toBe("₱2,400.00");
    expect(formatMoneyDecimal(150, "USD")).toBe("USD 150.00");
  });

  it("formats sale titles with item quantities and overflow count", () => {
    expect(formatSaleMovementTitle(baseSale())).toBe("Iced Latte ×2, Croissant");
    expect(
      formatSaleMovementTitle(
        baseSale({
          items: [
            { itemId: "1", name: "A", qty: 1, price: 10 },
            { itemId: "2", name: "B", qty: 1, price: 10 },
            { itemId: "3", name: "C", qty: 1, price: 10 },
          ],
        }),
      ),
    ).toBe("A, B +1 more");
    expect(formatSaleMovementTitle(baseSale({ items: [], receiptNo: "OR-0099" }))).toBe(
      "Sale OR-0099",
    );
  });

  it("computes today inflow/outflow, receivables, and unpaid bills", () => {
    const metrics = computeMoneySummary({
      todayStr: "2026-12-12",
      sales: [
        baseSale({ total: 18450 }),
        baseSale({ id: "sale-refund", status: "Refunded", total: 500 }),
        baseSale({ id: "sale-old", createdAt: "2026-12-11T12:00:00.000Z", total: 999 }),
      ],
      expenses: [
        baseExpense({ amount: 3800 }),
        baseExpense({ id: "exp-old", createdAt: "2026-12-11T10:00:00.000Z", amount: 700 }),
      ],
      bills: [
        baseBill({ id: "bill-unpaid", amount: 4800, status: "Due soon" }),
        baseBill({
          id: "bill-paid-today",
          amount: 2400,
          status: "Paid",
          paidAt: "2026-12-12T08:00:00.000Z",
        }),
      ],
      customers: [
        baseCustomer({ id: "c1", balanceOwed: 12300 }),
        baseCustomer({ id: "c2", balanceOwed: 0 }),
      ],
    });

    expect(metrics.moneyInToday).toBe(18450);
    expect(metrics.moneyOutToday).toBe(6200);
    expect(metrics.owedToYou).toBe(12300);
    expect(metrics.owingCustomerCount).toBe(1);
    expect(metrics.youOweSuppliers).toBe(4800);
    expect(metrics.unpaidBillCount).toBe(1);
    expect(metrics.dueSoonOrLateBillCount).toBe(1);
  });

  it("merges and sorts sales, expenses, and paid supplier bills newest-first", () => {
    const movements = buildLatestMoneyMovements({
      sales: [
        baseSale({
          id: "s-new",
          createdAt: "2026-12-12T10:42:00.000Z",
          timeLabel: "10:42 AM",
          method: "Cash",
          total: 335,
        }),
        baseSale({
          id: "s-gcash",
          createdAt: "2026-12-12T10:15:00.000Z",
          timeLabel: "10:15 AM",
          method: "GCash",
          items: [{ itemId: "i3", name: "Ham Sandwich", qty: 1, price: 150 }],
          total: 150,
        }),
        baseSale({
          id: "s-refund",
          status: "Refunded",
          createdAt: "2026-12-12T11:00:00.000Z",
        }),
      ],
      expenses: [baseExpense({ createdAt: "2026-12-12T09:10:00.000Z", amount: 2400 })],
      bills: [
        baseBill({
          id: "b-paid",
          supplierName: "Flour Mill",
          status: "Paid",
          paidAt: "2026-12-12T10:30:00.000Z",
          amount: 1200,
        }),
        baseBill({ id: "b-open", status: "Due soon" }),
      ],
      limit: 5,
    });

    expect(movements.map((m) => m.key)).toEqual([
      "sale-s-new",
      "bill-b-paid",
      "sale-s-gcash",
      "expense-exp-1",
    ]);
    expect(movements[0]).toMatchObject({
      inflow: true,
      title: "Iced Latte ×2, Croissant",
      subtitle: "10:42 AM · Sale",
      amount: 335,
    });
    expect(movements[1]).toMatchObject({
      inflow: false,
      title: "Flour Mill",
      amount: 1200,
    });
    expect(movements[2]).toMatchObject({
      inflow: true,
      title: "Ham Sandwich",
      subtitle: "10:15 AM · E-wallet",
      amount: 150,
    });
  });

  it("computes all-time cash flow totals and expands movement list beyond 20 items when requested", () => {
    const sales = Array.from({ length: 25 }, (_, i) =>
      baseSale({
        id: `s-${i}`,
        createdAt: `2026-12-12T10:${String(i).padStart(2, "0")}:00.000Z`,
        total: 100,
      }),
    );
    const expenses = [baseExpense({ id: "e-1", amount: 450 })];
    const bills = [
      baseBill({ id: "b-paid", status: "Paid", paidAt: "2026-12-12T08:00:00.000Z", amount: 300 }),
      baseBill({ id: "b-unpaid", status: "Due soon", amount: 900 }),
    ];

    const totals = computeCashFlowTotals({ sales, expenses, bills });
    expect(totals).toEqual({
      totalIn: 2500,
      totalOut: 750,
      netBalance: 1750,
    });

    const movements = buildLatestMoneyMovements({ sales, expenses, bills, limit: 120 });
    expect(movements.length).toBe(27);
  });

  it("wires payroll expenses with explicit payout dates into cashflow totals and linked finance cards", () => {
    const payrollExpenses: ExpenseEntry[] = [
      baseExpense({
        id: "exp-pay-cash",
        title: "Payroll (Dec 1 – Dec 15, 2026) · 2 staff",
        category: "Payroll",
        amount: 2400,
        paidWith: "Cash",
        expenseDate: "2026-12-17",
        createdAt: "2026-12-17T08:00:00.000Z",
      }),
      baseExpense({
        id: "exp-pay-gcash",
        title: "Payroll — Jose Abad (Dec 1 – Dec 15, 2026)",
        category: "Payroll",
        amount: 1250,
        paidWith: "GCash",
        expenseDate: "2026-12-16",
        createdAt: "2026-12-17T08:05:00.000Z",
      }),
      baseExpense({
        id: "exp-pay-bank",
        title: "Payroll — Maria Santos (Dec 1 – Dec 15, 2026)",
        category: "Payroll",
        amount: 1800,
        paidWith: "Bank",
        expenseDate: "2026-12-17",
        createdAt: "2026-12-17T08:10:00.000Z",
      }),
    ];

    const summary = computeMoneySummary({
      todayStr: "2026-12-17",
      sales: [],
      expenses: payrollExpenses,
      bills: [],
      customers: [],
    });
    // Respects expenseDate: Dec 16 payout is excluded from today (Dec 17) moneyOutToday
    expect(summary.moneyOutToday).toBe(4200);

    const totals = computeCashFlowTotals({ sales: [], expenses: payrollExpenses, bills: [] });
    expect(totals.totalOut).toBe(5450);
    expect(totals.netBalance).toBe(-5450);

    const cardBalances = deriveCardBalances({
      cards: DEFAULT_FINANCE_CARDS,
      sales: [],
      expenses: payrollExpenses,
      bills: [],
    });
    expect(cardBalances.find((c) => c.linkedChannel === "cash")?.outflowTotal).toBe(2400);
    expect(cardBalances.find((c) => c.linkedChannel === "ewallet")?.outflowTotal).toBe(1250);
    expect(cardBalances.find((c) => c.linkedChannel === "bank")?.outflowTotal).toBe(1800);
  });
});
