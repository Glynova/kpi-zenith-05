import type { ExpenseEntry, ShopBill, ShopCustomer, ShopSale } from "@/lib/shop-store";

export type MetallicFinish = "obsidian" | "gold" | "slate" | "emerald" | "rose" | "platinum";

export type FinanceCardKind = "cash" | "ewallet" | "bank" | "credit";

export type LinkedPaymentChannel = "cash" | "ewallet" | "bank" | null;

export type FinanceCard = {
  id: string;
  name: string;
  kind: FinanceCardKind;
  linkedChannel: LinkedPaymentChannel;
  institution?: string;
  last4?: string;
  holderName?: string;
  openingBalance: number;
  finish: MetallicFinish;
  isDefault?: boolean;
  qrCodeUrl?: string;
};

export function cardSupportsQrCode(kind: FinanceCardKind): boolean {
  return kind === "ewallet" || kind === "bank";
}

export function sanitizeCardQrCodeUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return trimmed;
  }
  // Tenant-scoped Supabase Storage object path (no whitespace or protocol injection)
  if (
    !/[:\s\\]/.test(trimmed) &&
    !trimmed.startsWith("/") &&
    !trimmed.includes("..") &&
    /^[a-zA-Z0-9._/-]+$/.test(trimmed) &&
    trimmed.includes("/")
  ) {
    return trimmed;
  }
  return undefined;
}

export function getPosWalletQrCards(cards: FinanceCard[]): FinanceCard[] {
  const eligible = cards.filter(
    (card) => cardSupportsQrCode(card.kind) && Boolean(sanitizeCardQrCodeUrl(card.qrCodeUrl)),
  );
  return [
    ...eligible.filter((card) => card.kind === "ewallet"),
    ...eligible.filter((card) => card.kind === "bank"),
  ];
}

export type RecurringFrequency = "weekly" | "monthly" | "quarterly";

export type RecurringCashItem = {
  id: string;
  title: string;
  direction: "inflow" | "outflow";
  amount: number;
  frequency: RecurringFrequency;
  nextDueDate: string; // YYYY-MM-DD
  cardId: string; // "all" or FinanceCard.id
  active: boolean;
};

export type FinanceTrackerSettings = {
  cards: FinanceCard[];
  recurring: RecurringCashItem[];
};

export type CardBalanceSummary = FinanceCard & {
  inflowTotal: number;
  outflowTotal: number;
  currentBalance: number;
};

export type CashProjectionPoint = {
  date: string; // YYYY-MM-DD
  label: string; // e.g. "Dec 14"
  dayIndex: number;
  balance: number;
  inflow: number;
  outflow: number;
  cumulativeInflow: number;
  cumulativeOutflow: number;
  events: string[];
};

export type CashProjectionResult = {
  startingBalance: number;
  projectedInflow: number;
  projectedOutflow: number;
  endingBalance: number;
  netChange: number;
  lowestBalance: number;
  dailySalesRunRate: number;
  dailyExpenseRunRate: number;
  points: CashProjectionPoint[];
};

export const METALLIC_FINISHES: Record<
  MetallicFinish,
  {
    label: string;
    surfaceClass: string;
    swatchClass: string;
    textClass: string;
    mutedTextClass: string;
    chipFill: string;
    borderClass: string;
    sheenColor: string;
  }
> = {
  obsidian: {
    label: "Obsidian Titanium",
    surfaceClass: "bg-[linear-gradient(135deg,#181c24_0%,#2b313d_42%,#11141a_100%)]",
    swatchClass: "bg-[linear-gradient(135deg,#181c24,#3a4252,#11141a)]",
    textClass: "text-zinc-50",
    mutedTextClass: "text-zinc-300/80",
    chipFill: "#d6c08a",
    borderClass: "border-white/15",
    sheenColor: "rgba(255,255,255,0.16)",
  },
  gold: {
    label: "Brushed Gold",
    surfaceClass: "bg-[linear-gradient(135deg,#6e5423_0%,#b89448_46%,#523d17_100%)]",
    swatchClass: "bg-[linear-gradient(135deg,#6e5423,#d4b46a,#523d17)]",
    textClass: "text-amber-50",
    mutedTextClass: "text-amber-100/80",
    chipFill: "#f2dfa6",
    borderClass: "border-amber-200/30",
    sheenColor: "rgba(255,244,204,0.24)",
  },
  slate: {
    label: "Slate Steel",
    surfaceClass: "bg-[linear-gradient(135deg,#1e293b_0%,#3e526d_48%,#131c2b_100%)]",
    swatchClass: "bg-[linear-gradient(135deg,#1e293b,#4f6788,#131c2b)]",
    textClass: "text-slate-50",
    mutedTextClass: "text-slate-200/80",
    chipFill: "#cfd8e3",
    borderClass: "border-sky-200/20",
    sheenColor: "rgba(205,228,255,0.2)",
  },
  emerald: {
    label: "Emerald Alloy",
    surfaceClass: "bg-[linear-gradient(135deg,#0c332b_0%,#196453_46%,#08221c_100%)]",
    swatchClass: "bg-[linear-gradient(135deg,#0c332b,#258972,#08221c)]",
    textClass: "text-emerald-50",
    mutedTextClass: "text-emerald-100/80",
    chipFill: "#d8c897",
    borderClass: "border-emerald-200/25",
    sheenColor: "rgba(180,255,230,0.18)",
  },
  rose: {
    label: "Rose Bronze",
    surfaceClass: "bg-[linear-gradient(135deg,#4f2a2d_0%,#8f5656_48%,#351b1d_100%)]",
    swatchClass: "bg-[linear-gradient(135deg,#4f2a2d,#b27471,#351b1d)]",
    textClass: "text-rose-50",
    mutedTextClass: "text-rose-100/80",
    chipFill: "#efd1bd",
    borderClass: "border-rose-200/25",
    sheenColor: "rgba(255,214,210,0.2)",
  },
  platinum: {
    label: "Platinum Silver",
    surfaceClass: "bg-[linear-gradient(135deg,#c9ced6_0%,#eef1f5_44%,#9ea7b4_100%)]",
    swatchClass: "bg-[linear-gradient(135deg,#b5bcc6,#f5f7fa,#8c96a4)]",
    textClass: "text-zinc-900",
    mutedTextClass: "text-zinc-700/85",
    chipFill: "#b89f63",
    borderClass: "border-zinc-900/15",
    sheenColor: "rgba(255,255,255,0.45)",
  },
};

export const METALLIC_FINISH_KEYS: MetallicFinish[] = [
  "obsidian",
  "gold",
  "slate",
  "emerald",
  "rose",
  "platinum",
];

export const DEFAULT_FINANCE_CARDS: FinanceCard[] = [
  {
    id: "wallet-cash",
    name: "Cash Drawer",
    kind: "cash",
    linkedChannel: "cash",
    institution: "On-hand register",
    openingBalance: 0,
    finish: "emerald",
    isDefault: true,
  },
  {
    id: "wallet-ewallet",
    name: "GCash / E-Wallet",
    kind: "ewallet",
    linkedChannel: "ewallet",
    institution: "Digital wallet",
    openingBalance: 0,
    finish: "slate",
    isDefault: true,
  },
  {
    id: "wallet-bank",
    name: "Bank / Card",
    kind: "bank",
    linkedChannel: "bank",
    institution: "Business account",
    openingBalance: 0,
    finish: "obsidian",
    isDefault: true,
  },
];

export function classifyPaymentChannel(raw: string | null | undefined): LinkedPaymentChannel {
  const s = String(raw ?? "")
    .trim()
    .toLowerCase();
  if (!s) return "cash";
  if (
    s.includes("gcash") ||
    s.includes("maya") ||
    s.includes("wallet") ||
    s.includes("qr") ||
    s.includes("digital")
  ) {
    return "ewallet";
  }
  if (
    s.includes("bank") ||
    s.includes("card") ||
    s.includes("transfer") ||
    s.includes("visa") ||
    s.includes("master") ||
    s.includes("bdo") ||
    s.includes("bpi") ||
    s.includes("unionbank") ||
    s.includes("credit") ||
    s.includes("debit")
  ) {
    return "bank";
  }
  if (s.includes("pay later") || s.includes("utang") || s.includes("credit term")) {
    return null;
  }
  return "cash";
}

export function normalizeFinanceSettings(raw: unknown): FinanceTrackerSettings {
  if (!raw || typeof raw !== "object") {
    return { cards: DEFAULT_FINANCE_CARDS, recurring: [] };
  }
  const obj = raw as { cards?: unknown; recurring?: unknown };
  const rawCards = Array.isArray(obj.cards) ? obj.cards : [];
  const cards: FinanceCard[] =
    rawCards.length > 0
      ? rawCards
          .filter((c): c is Record<string, unknown> => !!c && typeof c === "object")
          .map((c, idx) => {
            const finishRaw = String(c.finish ?? "obsidian") as MetallicFinish;
            const finish = finishRaw in METALLIC_FINISHES ? finishRaw : "obsidian";
            const kindRaw = String(c.kind ?? "bank") as FinanceCardKind;
            const kind: FinanceCardKind =
              kindRaw === "cash" ||
              kindRaw === "ewallet" ||
              kindRaw === "bank" ||
              kindRaw === "credit"
                ? kindRaw
                : "bank";
            const linkedRaw = c.linkedChannel;
            const linkedChannel: LinkedPaymentChannel =
              linkedRaw === "cash" || linkedRaw === "ewallet" || linkedRaw === "bank"
                ? linkedRaw
                : null;
            const qrCodeUrl = cardSupportsQrCode(kind)
              ? sanitizeCardQrCodeUrl(c.qrCodeUrl)
              : undefined;
            return {
              id: String(c.id || `card-${idx + 1}`),
              name: String(c.name || "Account"),
              kind,
              linkedChannel,
              institution: c.institution ? String(c.institution) : undefined,
              last4: c.last4 ? String(c.last4).replace(/\D/g, "").slice(-4) : undefined,
              holderName: c.holderName ? String(c.holderName) : undefined,
              openingBalance: Number.isFinite(Number(c.openingBalance))
                ? Number(c.openingBalance)
                : 0,
              finish,
              isDefault: Boolean(c.isDefault),
              ...(qrCodeUrl ? { qrCodeUrl } : {}),
            };
          })
      : DEFAULT_FINANCE_CARDS;

  const rawRecurring = Array.isArray(obj.recurring) ? obj.recurring : [];
  const recurring: RecurringCashItem[] = rawRecurring
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r, idx) => {
      const freqRaw = String(r.frequency ?? "monthly");
      const frequency: RecurringFrequency =
        freqRaw === "weekly" || freqRaw === "quarterly" ? freqRaw : "monthly";
      return {
        id: String(r.id || `rec-${idx + 1}`),
        title: String(r.title || "Recurring bill"),
        direction: r.direction === "inflow" ? "inflow" : "outflow",
        amount: Math.max(0, Number(r.amount) || 0),
        frequency,
        nextDueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(r.nextDueDate ?? ""))
          ? String(r.nextDueDate)
          : new Date().toISOString().slice(0, 10),
        cardId: String(r.cardId || "all"),
        active: r.active !== false,
      };
    });

  return { cards, recurring };
}

export function deriveCardBalances({
  cards,
  sales,
  expenses,
  bills,
}: {
  cards: FinanceCard[];
  sales: ShopSale[];
  expenses: ExpenseEntry[];
  bills: ShopBill[];
}): CardBalanceSummary[] {
  const inflowByChannel = new Map<string, number>([
    ["cash", 0],
    ["ewallet", 0],
    ["bank", 0],
  ]);
  const outflowByChannel = new Map<string, number>([
    ["cash", 0],
    ["ewallet", 0],
    ["bank", 0],
  ]);

  for (const s of sales) {
    if (s.status === "Refunded") continue;
    if (s.paymentBreakdown && s.paymentBreakdown.length > 0) {
      for (const leg of s.paymentBreakdown) {
        const ch = classifyPaymentChannel(leg.method);
        if (!ch) continue;
        inflowByChannel.set(ch, (inflowByChannel.get(ch) ?? 0) + (Number(leg.amount) || 0));
      }
      continue;
    }
    const ch = classifyPaymentChannel(s.method);
    if (!ch) continue;
    inflowByChannel.set(ch, (inflowByChannel.get(ch) ?? 0) + (Number(s.total) || 0));
  }

  for (const e of expenses) {
    const ch = classifyPaymentChannel(e.paidWith) ?? "cash";
    outflowByChannel.set(ch, (outflowByChannel.get(ch) ?? 0) + (Number(e.amount) || 0));
  }

  for (const b of bills) {
    if (b.status !== "Paid" || !b.paidAt) continue;
    const ch = classifyPaymentChannel(b.paymentMethod) ?? "cash";
    const amt = Number(b.netPayableAmount ?? b.amount) || 0;
    outflowByChannel.set(ch, (outflowByChannel.get(ch) ?? 0) + amt);
  }

  // Only attribute a live channel once (to the first card linked to it) so totals never double-count
  const claimedChannels = new Set<string>();

  return cards.map((card) => {
    let inflowTotal = 0;
    let outflowTotal = 0;
    if (card.linkedChannel && !claimedChannels.has(card.linkedChannel)) {
      claimedChannels.add(card.linkedChannel);
      inflowTotal = inflowByChannel.get(card.linkedChannel) ?? 0;
      outflowTotal = outflowByChannel.get(card.linkedChannel) ?? 0;
    }
    const opening = Number(card.openingBalance) || 0;
    return {
      ...card,
      inflowTotal,
      outflowTotal,
      currentBalance: opening + inflowTotal - outflowTotal,
    };
  });
}

function addDaysIso(baseDate: string, days: number): string {
  const [y, m, d] = baseDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

function formatShortDateLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return dt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function parseIsoDaySafe(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  const match = raw.match(/\d{4}-\d{2}-\d{2}/);
  if (match) return match[0];
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString().slice(0, 10);
  return fallback;
}

function addFrequencyStep(isoDate: string, frequency: RecurringFrequency): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (frequency === "weekly") {
    return addDaysIso(isoDate, 7);
  }
  const monthsToAdd = frequency === "quarterly" ? 3 : 1;
  const target = new Date(Date.UTC(y, (m || 1) - 1 + monthsToAdd, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d || 1, lastDay));
  return target.toISOString().slice(0, 10);
}

export function expandRecurringOccurrences(
  item: RecurringCashItem,
  startDate: string,
  endDate: string,
): string[] {
  if (!item.active || item.amount <= 0) return [];
  const dates: string[] = [];
  let cursor = item.nextDueDate;
  // Advance past dates until reaching startDate (cap iterations for safety)
  let guard = 0;
  while (cursor < startDate && guard < 120) {
    cursor = addFrequencyStep(cursor, item.frequency);
    guard += 1;
  }
  while (cursor <= endDate && guard < 240) {
    dates.push(cursor);
    cursor = addFrequencyStep(cursor, item.frequency);
    guard += 1;
  }
  return dates;
}

export function buildCashProjection({
  cardSummaries,
  selectedCardId,
  sales,
  expenses,
  bills,
  customers,
  recurring,
  horizonDays,
  todayStr = new Date().toISOString().slice(0, 10),
}: {
  cardSummaries: CardBalanceSummary[];
  selectedCardId: string; // "all" or card id
  sales: ShopSale[];
  expenses: ExpenseEntry[];
  bills: ShopBill[];
  customers: ShopCustomer[];
  recurring: RecurringCashItem[];
  horizonDays: 30 | 60 | 90;
  todayStr?: string;
}): CashProjectionResult {
  const selectedCard =
    selectedCardId === "all" ? null : (cardSummaries.find((c) => c.id === selectedCardId) ?? null);

  const startingBalance = selectedCard
    ? selectedCard.currentBalance
    : cardSummaries.reduce((sum, c) => sum + c.currentBalance, 0);

  const channelFilter = selectedCard ? selectedCard.linkedChannel : undefined;
  const windowStart30 = addDaysIso(todayStr, -29);
  const endDate = addDaysIso(todayStr, horizonDays);

  // Recent 30-day run-rates from real sales & expenses
  let recentSalesTotal = 0;
  for (const s of sales) {
    if (s.status === "Refunded") continue;
    const day = parseIsoDaySafe(s.createdAt, "");
    if (!day || day < windowStart30 || day > todayStr) continue;
    if (selectedCard && selectedCard.linkedChannel === null) continue;
    if (s.paymentBreakdown && s.paymentBreakdown.length > 0) {
      for (const leg of s.paymentBreakdown) {
        const ch = classifyPaymentChannel(leg.method);
        if (channelFilter !== undefined && channelFilter !== ch) continue;
        recentSalesTotal += Number(leg.amount) || 0;
      }
      continue;
    }
    const ch = classifyPaymentChannel(s.method);
    if (channelFilter !== undefined && channelFilter !== ch) continue;
    recentSalesTotal += Number(s.total) || 0;
  }

  let recentExpenseTotal = 0;
  for (const e of expenses) {
    const day = parseIsoDaySafe(
      e.expenseDate ?? e.createdAt,
      e.date?.includes("Today") ? todayStr : "",
    );
    if (!day || day < windowStart30 || day > todayStr) continue;
    const ch = classifyPaymentChannel(e.paidWith) ?? "cash";
    if (channelFilter !== undefined && channelFilter !== ch) continue;
    if (selectedCard && selectedCard.linkedChannel === null) continue;
    recentExpenseTotal += Number(e.amount) || 0;
  }

  // Spread observed 30-day activity across days (fallback divisor 30 keeps forecast conservative)
  const dailySalesRunRate = Math.round((recentSalesTotal / 30) * 100) / 100;
  const dailyExpenseRunRate = Math.round((recentExpenseTotal / 30) * 100) / 100;

  const scheduledIn = new Map<string, number>();
  const scheduledOut = new Map<string, number>();
  const eventsByDate = new Map<string, string[]>();

  const pushEvent = (date: string, label: string) => {
    const list = eventsByDate.get(date) ?? [];
    list.push(label);
    eventsByDate.set(date, list);
  };

  // Unpaid supplier bills (included on "all" or linked bank/cash cards)
  const includeGlobalObligations =
    !selectedCard || selectedCard.linkedChannel === "bank" || selectedCard.linkedChannel === "cash";
  if (includeGlobalObligations) {
    for (const b of bills) {
      if (b.status === "Paid") continue;
      if (selectedCard && b.paymentMethod) {
        const ch = classifyPaymentChannel(b.paymentMethod);
        if (ch && ch !== selectedCard.linkedChannel) continue;
      } else if (selectedCard && selectedCard.linkedChannel !== "bank") {
        // Default unlabelled supplier bills to bank/all view
        continue;
      }
      const amt = Number(b.netPayableAmount ?? b.amount) || 0;
      if (amt <= 0) continue;
      const rawDue = parseIsoDaySafe(b.dueDate, addDaysIso(todayStr, 7));
      const due = rawDue < todayStr ? addDaysIso(todayStr, 1) : rawDue;
      if (due <= endDate) {
        scheduledOut.set(due, (scheduledOut.get(due) ?? 0) + amt);
        pushEvent(due, `${b.supplierName} bill`);
      }
    }
  }

  // Expected receivables on combined view (assume collected within 14 days)
  if (!selectedCard) {
    const receivables = customers.reduce(
      (sum, c) => sum + Math.max(0, Number(c.balanceOwed) || 0),
      0,
    );
    if (receivables > 0) {
      const targetDay = addDaysIso(todayStr, Math.min(14, horizonDays));
      scheduledIn.set(targetDay, (scheduledIn.get(targetDay) ?? 0) + receivables);
      pushEvent(targetDay, "Expected receivables");
    }
  }

  // Active recurring inflows & outflows
  for (const rec of recurring) {
    if (!rec.active || rec.amount <= 0) continue;
    if (selectedCard && rec.cardId !== "all" && rec.cardId !== selectedCard.id) continue;
    const dates = expandRecurringOccurrences(rec, addDaysIso(todayStr, 1), endDate);
    for (const d of dates) {
      if (rec.direction === "inflow") {
        scheduledIn.set(d, (scheduledIn.get(d) ?? 0) + rec.amount);
      } else {
        scheduledOut.set(d, (scheduledOut.get(d) ?? 0) + rec.amount);
      }
      pushEvent(d, rec.title);
    }
  }

  const points: CashProjectionPoint[] = [
    {
      date: todayStr,
      label: "Today",
      dayIndex: 0,
      balance: Math.round(startingBalance * 100) / 100,
      inflow: 0,
      outflow: 0,
      cumulativeInflow: 0,
      cumulativeOutflow: 0,
      events: [],
    },
  ];

  let runningBalance = startingBalance;
  let cumulativeInflow = 0;
  let cumulativeOutflow = 0;
  let lowestBalance = startingBalance;

  for (let i = 1; i <= horizonDays; i += 1) {
    const d = addDaysIso(todayStr, i);
    const dayIn = dailySalesRunRate + (scheduledIn.get(d) ?? 0);
    const dayOut = dailyExpenseRunRate + (scheduledOut.get(d) ?? 0);
    runningBalance += dayIn - dayOut;
    cumulativeInflow += dayIn;
    cumulativeOutflow += dayOut;
    if (runningBalance < lowestBalance) lowestBalance = runningBalance;

    points.push({
      date: d,
      label: formatShortDateLabel(d),
      dayIndex: i,
      balance: Math.round(runningBalance * 100) / 100,
      inflow: Math.round(dayIn * 100) / 100,
      outflow: Math.round(dayOut * 100) / 100,
      cumulativeInflow: Math.round(cumulativeInflow * 100) / 100,
      cumulativeOutflow: Math.round(cumulativeOutflow * 100) / 100,
      events: eventsByDate.get(d) ?? [],
    });
  }

  const endingBalance = Math.round(runningBalance * 100) / 100;

  return {
    startingBalance: Math.round(startingBalance * 100) / 100,
    projectedInflow: Math.round(cumulativeInflow * 100) / 100,
    projectedOutflow: Math.round(cumulativeOutflow * 100) / 100,
    endingBalance,
    netChange: Math.round((endingBalance - startingBalance) * 100) / 100,
    lowestBalance: Math.round(lowestBalance * 100) / 100,
    dailySalesRunRate,
    dailyExpenseRunRate,
    points,
  };
}

const LOCAL_STORAGE_KEY_PREFIX = "daraven_finance_tracker_";

export function readLocalFinanceSettings(
  businessId: string | null | undefined,
): FinanceTrackerSettings | null {
  if (typeof window === "undefined" || !businessId) return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${businessId}`);
    if (!raw) return null;
    return normalizeFinanceSettings(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeLocalFinanceSettings(
  businessId: string | null | undefined,
  settings: FinanceTrackerSettings,
): void {
  if (typeof window === "undefined" || !businessId) return;
  try {
    window.localStorage.setItem(
      `${LOCAL_STORAGE_KEY_PREFIX}${businessId}`,
      JSON.stringify(settings),
    );
  } catch {
    // ignore quota errors
  }
}
