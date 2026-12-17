import { describe, expect, it } from "vitest";

import { isoDateKey } from "@/lib/date-range";
import { buildPayslipAdjustmentKey } from "@/lib/employee-id";
import {
  buildCashProjection,
  DEFAULT_FINANCE_CARDS,
  deriveCardBalances,
} from "@/lib/money-projection";
import { computeCashFlowTotals, computeMoneySummary } from "@/lib/money-summary";
import {
  buildPayrollExpenseNote,
  buildPayrollExpenseTitle,
  buildTimeHistoryReport,
  findOverlappingPayrollPayouts,
  normalizePayrollPayoutRecord,
  type PayrollPayoutRecord,
} from "@/lib/payslip";
import type { ExpenseEntry, StaffMember } from "@/lib/shop-store";

describe("end-to-end payroll payout & financial reconciliation", () => {
  const staff: StaffMember[] = [
    {
      id: "emp-1",
      employeeCode: "EMP-0001",
      name: "Jose Abad",
      role: "Cashier",
      phone: "",
      email: "",
      dailyRate: 800, // 100/hr regular
      overtimeMode: "multiplier",
      overtimeMultiplier: 1.25,
      overtimeHourlyRate: null,
      defaultAddition: 100,
      defaultDeduction: 0,
      defaultAdjustmentNote: "Meal allowance",
      status: "Off today",
      hoursThisPeriod: 9,
      salesThisPeriod: 0,
    },
    {
      id: "emp-2",
      employeeCode: "EMP-0002",
      name: "Maria Santos",
      role: "Regular",
      phone: "",
      email: "",
      dailyRate: 640, // 80/hr regular
      overtimeMode: "multiplier",
      overtimeMultiplier: 1.25,
      overtimeHourlyRate: null,
      defaultAddition: 0,
      defaultDeduction: 50,
      defaultAdjustmentNote: null,
      status: "Off today",
      hoursThisPeriod: 8,
      salesThisPeriod: 0,
    },
  ];

  it("reconciles custom period shifts, overrides/additions/deductions, Cash Drawer, Finance Cards, Money Summary, Reports, and Void reversal", () => {
    const startDate = "2026-12-01";
    const endDate = "2026-12-15";
    const payoutDate = "2026-12-17";
    const createdAtIso = "2026-12-17T08:00:00.000Z";

    const periodKeyEmp2 = buildPayslipAdjustmentKey({
      staffId: "emp-2",
      startDate,
      endDate,
    });

    const report = buildTimeHistoryReport({
      staff,
      attendanceLogs: [
        // Jose: 9 hours -> 8h regular (800) + 1h OT @ 1.25x (125) = 925 calculated + 100 default add = 1025
        {
          id: "att-1",
          employeeId: "emp-1",
          workDate: "2026-12-10",
          timeIn: "2026-12-10T01:00:00.000Z",
          timeOut: "2026-12-10T10:00:00.000Z",
          status: "present",
        },
        // Maria: 8 hours -> 640 calculated, overridden to 700 - 50 default deduction = 650
        {
          id: "att-2",
          employeeId: "emp-2",
          workDate: "2026-12-11",
          timeIn: "2026-12-11T01:00:00.000Z",
          timeOut: "2026-12-11T09:00:00.000Z",
          status: "present",
        },
      ],
      payslipAdjustments: {
        [periodKeyEmp2]: {
          overrideBasePay: 700,
          addition: null,
          deduction: null,
          note: "Adjusted base",
          updatedAt: createdAtIso,
        },
      },
      startDate,
      endDate,
      employeeId: "all",
    });

    expect(report.payslips.find((p) => p.staffId === "emp-1")?.netPay).toBe(1025);
    expect(report.payslips.find((p) => p.staffId === "emp-2")?.netPay).toBe(650);
    expect(report.totalNetPay).toBe(1675);

    // 1. Confirm combined Cash payout with open Cash Drawer deduction
    const cashExpenseId = "exp-cash-payroll-1";
    const cashPayout = normalizePayrollPayoutRecord({
      id: "payout-cash-1",
      startDate,
      endDate,
      payoutDate,
      paymentMethod: "Cash",
      entryMode: "combined",
      totalAmount: 1675,
      staffCount: 2,
      note: "Mid-month run",
      expenseIds: [cashExpenseId],
      createdAt: createdAtIso,
      createdBy: "owner@shop.test",
      cashDrawerDeducted: true,
      cashDrawerAmount: 1675,
      items: report.payslips.map((p) => ({
        staffId: p.staffId,
        staffName: p.name,
        employeeCode: p.employeeCode,
        workedMinutes: p.workedMinutes,
        regularMinutes: p.regularMinutes,
        overtimeMinutes: p.overtimeMinutes,
        regularPay: p.regularPay,
        overtimePay: p.overtimePay,
        effectiveBasePay: p.effectiveBasePay,
        additionAmount: p.additionAmount,
        deductionAmount: p.deductionAmount,
        netPay: p.netPay,
      })),
    })!;

    let expenses: ExpenseEntry[] = [
      {
        id: cashExpenseId,
        title: buildPayrollExpenseTitle({
          entryMode: "combined",
          startDate,
          endDate,
          staffCount: 2,
        }),
        category: "Payroll",
        amount: cashPayout.totalAmount,
        paidWith: "Cash",
        expenseDate: payoutDate,
        date: "Dec 17",
        createdAt: createdAtIso,
        note: buildPayrollExpenseNote({
          startDate,
          endDate,
          payoutDate,
          staffNames: ["Jose Abad", "Maria Santos"],
          userNote: "Mid-month run",
        }),
        supplierName: "Staff payroll (2)",
      },
    ];
    let payouts: PayrollPayoutRecord[] = [cashPayout];
    let cashRemovedToday = 1675;
    const openingCash = 5000;

    // Duplicate period check catches both staff
    expect(
      findOverlappingPayrollPayouts({
        payouts,
        staffId: "emp-1",
        startDate,
        endDate,
      }),
    ).toHaveLength(1);

    // Cashflow, Money Summary, Finance Cards, and Projection reflect disbursement on payoutDate
    const summaryBeforeVoid = computeMoneySummary({
      sales: [],
      expenses,
      bills: [],
      customers: [],
      todayIso: payoutDate,
      timezone: "Asia/Manila",
    });
    expect(summaryBeforeVoid.moneyOutToday).toBe(1675);

    const cardsBeforeVoid = deriveCardBalances({
      cards: DEFAULT_FINANCE_CARDS,
      sales: [],
      expenses,
      bills: [],
    });
    const cashCardBeforeVoid = cardsBeforeVoid.find((c) => c.linkedChannel === "cash")!;
    expect(cashCardBeforeVoid.outflowTotal).toBe(1675);
    expect(cashCardBeforeVoid.currentBalance).toBe(-1675);

    const cashDrawerExpected = openingCash - cashRemovedToday;
    expect(cashDrawerExpected).toBe(3325);

    // 2. Backdated GCash payout uses expenseDate in Reports & Projection without touching Cash Drawer
    const backdatedDate = "2026-12-05";
    const backdatedExpense: ExpenseEntry = {
      id: "exp-gcash-backdated",
      title: buildPayrollExpenseTitle({
        entryMode: "per_staff",
        startDate: "2026-11-16",
        endDate: "2026-11-30",
        staffCount: 1,
        staffName: "Jose Abad",
      }),
      category: "Payroll",
      amount: 900,
      paidWith: "GCash",
      expenseDate: backdatedDate,
      date: "Dec 5",
      createdAt: createdAtIso,
      supplierName: "Jose Abad",
    };
    expenses = [backdatedExpense, ...expenses];

    const tz = "Asia/Manila";
    const expensesOnDec17 = expenses.filter(
      (e) => isoDateKey(e.expenseDate ?? e.createdAt, tz) === payoutDate,
    );
    const expensesOnDec5 = expenses.filter(
      (e) => isoDateKey(e.expenseDate ?? e.createdAt, tz) === backdatedDate,
    );
    expect(expensesOnDec17.reduce((s, e) => s + e.amount, 0)).toBe(1675);
    expect(expensesOnDec5.reduce((s, e) => s + e.amount, 0)).toBe(900);

    const cardSummaries = deriveCardBalances({
      cards: DEFAULT_FINANCE_CARDS,
      sales: [],
      expenses,
      bills: [],
    });
    const projection = buildCashProjection({
      cardSummaries,
      selectedCardId: "all",
      recurring: [],
      sales: [],
      expenses,
      bills: [],
      customers: [],
      horizonDays: 30,
      todayStr: payoutDate,
    });
    expect(projection.startingBalance).toBe(-2575);

    // 3. Voiding the Dec 17 Cash payout cleanly reverses expenses, Finance Card, Cash Drawer, and overlap lock
    const voidTarget = payouts.find((p) => p.id === cashPayout.id)!;
    const voidExpenseIds = new Set(voidTarget.expenseIds);
    expenses = expenses.filter((e) => !voidExpenseIds.has(e.id));
    payouts = payouts.filter((p) => p.id !== voidTarget.id);
    if (voidTarget.cashDrawerDeducted && voidTarget.payoutDate === payoutDate) {
      cashRemovedToday = Math.max(0, cashRemovedToday - (voidTarget.cashDrawerAmount ?? 0));
    }

    expect(cashRemovedToday).toBe(0);
    expect(
      findOverlappingPayrollPayouts({
        payouts,
        staffId: "emp-1",
        startDate,
        endDate,
      }),
    ).toHaveLength(0);
    expect(
      computeCashFlowTotals({
        sales: [],
        expenses,
        bills: [],
      }).totalOut,
    ).toBe(900);
    expect(
      deriveCardBalances({
        cards: DEFAULT_FINANCE_CARDS,
        sales: [],
        expenses,
        bills: [],
      }).find((c) => c.linkedChannel === "cash")?.currentBalance,
    ).toBe(0);
  });
});
