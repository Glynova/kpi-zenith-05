import { describe, expect, it } from "vitest";
import {
  buildCashProjection,
  cardSupportsQrCode,
  DEFAULT_FINANCE_CARDS,
  deriveCardBalances,
  expandRecurringOccurrences,
  getEwalletFinanceCards,
  getPosWalletQrCards,
  normalizeFinanceSettings,
  sanitizeCardQrCodeUrl,
} from "@/lib/money-projection";
import type { ExpenseEntry, ShopBill, ShopCustomer, ShopSale } from "@/lib/shop-store";

describe("money-projection", () => {
  it("derives live balances per wallet channel without double-counting linked cards", () => {
    const sales = [
      { id: "s1", status: "Paid", method: "Cash", total: 1000, createdAt: "2026-12-10T10:00:00Z" },
      { id: "s2", status: "Paid", method: "GCash", total: 2500, createdAt: "2026-12-11T10:00:00Z" },
      { id: "s3", status: "Paid", method: "Card", total: 4000, createdAt: "2026-12-12T10:00:00Z" },
      {
        id: "s4",
        status: "Refunded",
        method: "Cash",
        total: 500,
        createdAt: "2026-12-12T11:00:00Z",
      },
    ] as ShopSale[];

    const expenses = [
      {
        id: "e1",
        title: "Ice",
        amount: 200,
        paidWith: "Cash",
        date: "2026-12-12",
        createdAt: "2026-12-12T08:00:00Z",
      },
    ] as ExpenseEntry[];

    const bills = [
      {
        id: "b1",
        supplierName: "Roaster",
        amount: 1000,
        status: "Paid",
        paidAt: "2026-12-12T09:00:00Z",
        paymentMethod: "Bank transfer",
      },
    ] as ShopBill[];

    const cards = [
      { ...DEFAULT_FINANCE_CARDS[0], openingBalance: 500 },
      DEFAULT_FINANCE_CARDS[1],
      DEFAULT_FINANCE_CARDS[2],
      {
        id: "custom-bank",
        name: "BDO Reserve",
        kind: "bank" as const,
        linkedChannel: "bank" as const,
        openingBalance: 10000,
        finish: "gold" as const,
      },
    ];

    const summaries = deriveCardBalances({ cards, sales, expenses, bills });
    expect(summaries.find((c) => c.id === "wallet-cash")!.currentBalance).toBe(1300);
    expect(summaries.find((c) => c.id === "wallet-ewallet")!.currentBalance).toBe(2500);
    expect(summaries.find((c) => c.id === "wallet-bank")!.currentBalance).toBe(3000);
    // Second card linked to the same channel keeps only its own opening balance (no double counting)
    expect(summaries.find((c) => c.id === "custom-bank")!.currentBalance).toBe(10000);
  });

  it("expands weekly, monthly, and quarterly recurring occurrences accurately", () => {
    const weekly = expandRecurringOccurrences(
      {
        id: "r1",
        title: "Restock",
        direction: "outflow",
        amount: 500,
        frequency: "weekly",
        nextDueDate: "2026-12-01",
        cardId: "all",
        active: true,
      },
      "2026-12-14",
      "2027-01-13",
    );
    expect(weekly).toEqual(["2026-12-15", "2026-12-22", "2026-12-29", "2027-01-05", "2027-01-12"]);

    const monthly = expandRecurringOccurrences(
      {
        id: "r2",
        title: "Rent",
        direction: "outflow",
        amount: 20000,
        frequency: "monthly",
        nextDueDate: "2026-12-31",
        cardId: "all",
        active: true,
      },
      "2026-12-14",
      "2027-03-14",
    );
    expect(monthly).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
  });

  it("projects 30 / 60 / 90-day cash balances incorporating run-rates, bills, receivables, and recurring items", () => {
    const sales = [
      { id: "s1", status: "Paid", method: "Cash", total: 30000, createdAt: "2026-12-10T10:00:00Z" },
    ] as ShopSale[];
    const expenses = [
      {
        id: "e1",
        title: "Supplies",
        amount: 9000,
        paidWith: "Cash",
        date: "2026-12-10",
        createdAt: "2026-12-10T10:00:00Z",
      },
    ] as ExpenseEntry[];
    const bills = [
      {
        id: "b1",
        supplierName: "Milk Co",
        category: "Suppliers",
        amount: 4000,
        status: "Due soon",
        dueDate: "2026-12-20",
      },
    ] as ShopBill[];
    const customers = [{ id: "c1", name: "Cafe Partner", balanceOwed: 5000 }] as ShopCustomer[];

    const cardSummaries = deriveCardBalances({
      cards: [{ ...DEFAULT_FINANCE_CARDS[0], openingBalance: 10000 }],
      sales,
      expenses,
      bills: [],
    });

    const result30 = buildCashProjection({
      cardSummaries,
      selectedCardId: "all",
      sales,
      expenses,
      bills,
      customers,
      recurring: [
        {
          id: "rent",
          title: "Store Rent",
          direction: "outflow",
          amount: 12000,
          frequency: "monthly",
          nextDueDate: "2026-12-25",
          cardId: "all",
          active: true,
        },
      ],
      horizonDays: 30,
      todayStr: "2026-12-13",
    });

    expect(result30.startingBalance).toBe(31000);
    expect(result30.dailySalesRunRate).toBe(1000);
    expect(result30.dailyExpenseRunRate).toBe(300);
    // 30 days * 1000 sales + 5000 receivables = 35000
    expect(result30.projectedInflow).toBe(35000);
    // 30 days * 300 expenses + 4000 bill + 12000 rent = 25000
    expect(result30.projectedOutflow).toBe(25000);
    expect(result30.endingBalance).toBe(41000);
    expect(result30.points).toHaveLength(31);
    expect(result30.points.find((p) => p.date === "2026-12-25")?.events).toContain("Store Rent");
  });

  it("validates, normalizes, and restricts payment QR codes to E-Wallet cards for POS checkout", () => {
    expect(cardSupportsQrCode("ewallet")).toBe(true);
    expect(cardSupportsQrCode("bank")).toBe(false);
    expect(cardSupportsQrCode("cash")).toBe(false);
    expect(cardSupportsQrCode("credit")).toBe(false);

    expect(sanitizeCardQrCodeUrl("biz-1/card-qr-123.png")).toBe("biz-1/card-qr-123.png");
    expect(sanitizeCardQrCodeUrl("data:image/png;base64,AAAA")).toBe("data:image/png;base64,AAAA");
    expect(sanitizeCardQrCodeUrl("javascript:alert(1)")).toBeUndefined();
    expect(sanitizeCardQrCodeUrl("../secret/path.png")).toBeUndefined();

    const normalized = normalizeFinanceSettings({
      cards: [
        {
          id: "c-cash",
          name: "Till",
          kind: "cash",
          qrCodeUrl: "biz-1/ignored.png",
        },
        {
          id: "c-bank",
          name: "BPI QR",
          kind: "bank",
          qrCodeUrl: "biz-1/card-qr-bpi.png",
        },
        {
          id: "c-ewallet",
          name: "My GCash",
          kind: "ewallet",
          qrCodeUrl: "biz-1/card-qr-gcash.png",
        },
        {
          id: "c-ewallet-no-qr",
          name: "Maya Business",
          kind: "ewallet",
        },
        {
          id: "c-bank-empty",
          name: "UnionBank",
          kind: "bank",
        },
      ],
    });

    expect(normalized.cards[0].qrCodeUrl).toBeUndefined();
    expect(normalized.cards[1].qrCodeUrl).toBeUndefined();
    expect(normalized.cards[2].qrCodeUrl).toBe("biz-1/card-qr-gcash.png");

    // All E-wallet cards appear in POS / Payroll E-wallet account pickers even without QR codes
    const allEwallets = getEwalletFinanceCards(normalized.cards);
    expect(allEwallets.map((c) => c.id)).toEqual(["c-ewallet", "c-ewallet-no-qr"]);

    // Only E-wallet cards with QR codes appear in POS store QR checkout
    const posQrCards = getPosWalletQrCards(normalized.cards);
    expect(posQrCards.map((c) => c.id)).toEqual(["c-ewallet"]);
  });
});
