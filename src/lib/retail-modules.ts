/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from "@/lib/db";
import { assertActiveBusinessSubscription } from "@/lib/subscription-guard";
import type { SaleItemLine, ShopItem } from "@/lib/shop-store";

export const RETAIL_TABLES = {
  loyaltyPrograms: "loyalty_programs",
  loyaltyLedger: "loyalty_ledger",
  giftCards: "gift_cards",
  giftCardRedemptions: "gift_card_redemptions",
  shopPromotions: "shop_promotions",
  diningTables: "dining_tables",
} as const;

export type LoyaltyProgramConfig = {
  enabled: boolean;
  earnPesoPerPoint: number;
  redeemPesoPerPoint: number;
  rewardThreshold: number;
  rewardDescription: string;
};

export const DEFAULT_LOYALTY_CONFIG: LoyaltyProgramConfig = {
  enabled: true,
  earnPesoPerPoint: 10,
  redeemPesoPerPoint: 1,
  rewardThreshold: 300,
  rewardDescription: "Free drink or reward voucher",
};

export type LoyaltyLedgerEntry = {
  id: string;
  customerId: string;
  customerName: string;
  points: number;
  note: string;
  createdAt: string;
};

export type GiftCardRecord = {
  id: string;
  code: string;
  recipientName: string;
  initialBalance: number;
  remainingBalance: number;
  paymentMethod: "Cash" | "GCash" | "Card";
  status: "active" | "used" | "void";
  createdAt: string;
};

export type ShopPromoRecord = {
  id: string;
  name: string;
  promoType: "percent" | "amount" | "bxgy";
  value: number;
  scope: "all" | "category" | "item";
  scopeLabel: string;
  schedule: "every_day" | "weekdays" | "weekends";
  timeWindow: string;
  active: boolean;
  createdAt: string;
};

export type RetailModulesSnapshot = {
  loyaltyConfig: LoyaltyProgramConfig;
  loyaltyLedger: LoyaltyLedgerEntry[];
  giftCards: GiftCardRecord[];
  promotions: ShopPromoRecord[];
  missingTables: string[];
};

function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; status?: number };
  const msg = (e.message ?? "").toLowerCase();
  return (
    e.code === "PGRST205" ||
    e.code === "42P01" ||
    e.status === 404 ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

async function readExtra(businessId: string): Promise<Record<string, any>> {
  const { data } = await db
    .from("business_settings")
    .select("extra")
    .eq("business_id", businessId)
    .maybeSingle();
  return ((data?.extra as Record<string, any>) ?? {}) as Record<string, any>;
}

async function writeExtraPatch(businessId: string, patch: Record<string, any>) {
  const current = await readExtra(businessId);
  const next = { ...current, ...patch };
  const { error } = await db
    .from("business_settings")
    .update({ extra: next })
    .eq("business_id", businessId);
  if (error) throw error;
}

export async function fetchRetailModules(businessId: string): Promise<RetailModulesSnapshot> {
  const missingTables: string[] = [];
  const extra = await readExtra(businessId);

  let loyaltyConfig: LoyaltyProgramConfig = {
    ...DEFAULT_LOYALTY_CONFIG,
    ...((extra.loyalty_program as Partial<LoyaltyProgramConfig>) ?? {}),
  };
  let loyaltyLedger: LoyaltyLedgerEntry[] = Array.isArray(extra.loyalty_ledger)
    ? (extra.loyalty_ledger as LoyaltyLedgerEntry[])
    : [];
  let giftCards: GiftCardRecord[] = Array.isArray(extra.gift_cards)
    ? (extra.gift_cards as GiftCardRecord[])
    : [];
  let promotions: ShopPromoRecord[] = Array.isArray(extra.shop_promos)
    ? (extra.shop_promos as ShopPromoRecord[])
    : [];

  const dyn = db as unknown as {
    from: (t: string) => any;
  };

  const [progRes, ledgerRes, cardsRes, promosRes] = await Promise.all([
    dyn.from(RETAIL_TABLES.loyaltyPrograms).select("*").eq("business_id", businessId).maybeSingle(),
    dyn
      .from(RETAIL_TABLES.loyaltyLedger)
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(200),
    dyn
      .from(RETAIL_TABLES.giftCards)
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(200),
    dyn
      .from(RETAIL_TABLES.shopPromotions)
      .select("*")
      .eq("business_id", businessId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (progRes.error) {
    if (isMissingRelationError(progRes.error)) missingTables.push(RETAIL_TABLES.loyaltyPrograms);
  } else if (progRes.data) {
    loyaltyConfig = {
      enabled: progRes.data.enabled !== false,
      earnPesoPerPoint: Number(progRes.data.earn_peso_per_point ?? 10) || 10,
      redeemPesoPerPoint: Number(progRes.data.redeem_peso_per_point ?? 1) || 1,
      rewardThreshold: Number(progRes.data.reward_threshold ?? 300) || 300,
      rewardDescription: String(
        progRes.data.reward_description ?? DEFAULT_LOYALTY_CONFIG.rewardDescription,
      ),
    };
  }

  if (ledgerRes.error) {
    if (isMissingRelationError(ledgerRes.error)) missingTables.push(RETAIL_TABLES.loyaltyLedger);
  } else if (Array.isArray(ledgerRes.data)) {
    loyaltyLedger = ledgerRes.data.map((r: any) => ({
      id: String(r.id),
      customerId: String(r.customer_id ?? ""),
      customerName: String(r.customer_name ?? ""),
      points: Number(r.points ?? 0),
      note: String(r.note ?? ""),
      createdAt: String(r.created_at ?? new Date().toISOString()),
    }));
  }

  if (cardsRes.error) {
    if (isMissingRelationError(cardsRes.error)) missingTables.push(RETAIL_TABLES.giftCards);
  } else if (Array.isArray(cardsRes.data)) {
    giftCards = cardsRes.data.map((c: any) => ({
      id: String(c.id),
      code: String(c.code),
      recipientName: String(c.recipient_name ?? ""),
      initialBalance: Number(c.initial_balance ?? 0),
      remainingBalance: Number(c.remaining_balance ?? 0),
      paymentMethod: (c.payment_method as GiftCardRecord["paymentMethod"]) || "Cash",
      status: (c.status as GiftCardRecord["status"]) || "active",
      createdAt: String(c.created_at ?? new Date().toISOString()),
    }));
  }

  if (promosRes.error) {
    if (isMissingRelationError(promosRes.error)) missingTables.push(RETAIL_TABLES.shopPromotions);
  } else if (Array.isArray(promosRes.data)) {
    promotions = promosRes.data.map((p: any) => ({
      id: String(p.id),
      name: String(p.name),
      promoType: (p.promo_type as ShopPromoRecord["promoType"]) || "percent",
      value: Number(p.value ?? 0),
      scope: (p.scope as ShopPromoRecord["scope"]) || "all",
      scopeLabel: String(p.scope_label ?? "All items"),
      schedule: (p.schedule as ShopPromoRecord["schedule"]) || "every_day",
      timeWindow: String(p.time_window ?? ""),
      active: p.active !== false,
      createdAt: String(p.created_at ?? new Date().toISOString()),
    }));
  }

  return {
    loyaltyConfig,
    loyaltyLedger,
    giftCards,
    promotions,
    missingTables,
  };
}

export async function saveLoyaltyConfig(businessId: string, config: LoyaltyProgramConfig) {
  await assertActiveBusinessSubscription(businessId);
  await writeExtraPatch(businessId, { loyalty_program: config });
  const dyn = db as unknown as { from: (t: string) => any };
  const { error } = await dyn.from(RETAIL_TABLES.loyaltyPrograms).upsert(
    {
      business_id: businessId,
      enabled: config.enabled,
      earn_peso_per_point: config.earnPesoPerPoint,
      redeem_peso_per_point: config.redeemPesoPerPoint,
      reward_threshold: config.rewardThreshold,
      reward_description: config.rewardDescription,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "business_id" },
  );
  if (error && !isMissingRelationError(error)) {
    throw error;
  }
}

export async function appendLoyaltyEntry(
  businessId: string,
  entry: Omit<LoyaltyLedgerEntry, "id" | "createdAt"> & {
    userId?: string | null;
    saleId?: string | null;
  },
) {
  await assertActiveBusinessSubscription(businessId);
  const newEntry: LoyaltyLedgerEntry = {
    id: `pts-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    customerId: entry.customerId,
    customerName: entry.customerName,
    points: entry.points,
    note: entry.note,
    createdAt: new Date().toISOString(),
  };

  const extra = await readExtra(businessId);
  const existing = Array.isArray(extra.loyalty_ledger)
    ? (extra.loyalty_ledger as LoyaltyLedgerEntry[])
    : [];
  await writeExtraPatch(businessId, {
    loyalty_ledger: [newEntry, ...existing].slice(0, 200),
  });

  const dyn = db as unknown as { from: (t: string) => any };
  const { error } = await dyn.from(RETAIL_TABLES.loyaltyLedger).insert({
    business_id: businessId,
    customer_id: entry.customerId || null,
    customer_name: entry.customerName,
    sale_id: entry.saleId ?? null,
    points: entry.points,
    note: entry.note,
    created_by: entry.userId ?? null,
  });
  if (error && !isMissingRelationError(error)) {
    throw error;
  }
  return newEntry;
}

export function generateGiftCardCode(): string {
  const n = Math.floor(1000 + Math.random() * 9000);
  return `GC-${n}`;
}

export async function issueGiftCard(
  businessId: string,
  input: {
    amount: number;
    recipientName: string;
    paymentMethod: "Cash" | "GCash" | "Card";
    userId?: string | null;
  },
): Promise<GiftCardRecord> {
  await assertActiveBusinessSubscription(businessId);
  const code = generateGiftCardCode();
  const card: GiftCardRecord = {
    id: `gc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    code,
    recipientName: input.recipientName.trim() || "Walk-in guest",
    initialBalance: input.amount,
    remainingBalance: input.amount,
    paymentMethod: input.paymentMethod,
    status: "active",
    createdAt: new Date().toISOString(),
  };

  const extra = await readExtra(businessId);
  const existing = Array.isArray(extra.gift_cards) ? (extra.gift_cards as GiftCardRecord[]) : [];
  await writeExtraPatch(businessId, { gift_cards: [card, ...existing] });

  const dyn = db as unknown as { from: (t: string) => any };
  const { data, error } = await dyn
    .from(RETAIL_TABLES.giftCards)
    .insert({
      business_id: businessId,
      code: card.code,
      recipient_name: card.recipientName,
      initial_balance: card.initialBalance,
      remaining_balance: card.remainingBalance,
      payment_method: card.paymentMethod,
      status: "active",
      issued_by: input.userId ?? null,
    })
    .select("*")
    .maybeSingle();

  if (error && !isMissingRelationError(error)) {
    throw error;
  }
  if (data?.id) {
    return { ...card, id: String(data.id), code: String(data.code) };
  }
  return card;
}

export async function redeemGiftCard(
  businessId: string,
  input: {
    cardId: string;
    amountToUse: number;
    saleId?: string | null;
    userId?: string | null;
  },
): Promise<GiftCardRecord | null> {
  await assertActiveBusinessSubscription(businessId);
  const extra = await readExtra(businessId);
  const existing = Array.isArray(extra.gift_cards) ? (extra.gift_cards as GiftCardRecord[]) : [];
  let updatedCard: GiftCardRecord | null = null;
  const nextCards = existing.map((c) => {
    if (c.id !== input.cardId) return c;
    const rem = Math.max(0, Number((c.remainingBalance - input.amountToUse).toFixed(2)));
    updatedCard = {
      ...c,
      remainingBalance: rem,
      status: rem <= 0 ? "used" : "active",
    };
    return updatedCard;
  });
  if (nextCards.length > 0) {
    await writeExtraPatch(businessId, { gift_cards: nextCards });
  }

  const dyn = db as unknown as { from: (t: string) => any };
  const { data: dbCard, error: fetchErr } = await dyn
    .from(RETAIL_TABLES.giftCards)
    .select("*")
    .eq("id", input.cardId)
    .eq("business_id", businessId)
    .maybeSingle();

  if (!fetchErr && dbCard) {
    const rem = Math.max(0, Number(dbCard.remaining_balance ?? 0) - input.amountToUse);
    const nextStatus = rem <= 0 ? "used" : "active";
    await dyn
      .from(RETAIL_TABLES.giftCards)
      .update({
        remaining_balance: rem,
        status: nextStatus,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.cardId);

    await dyn.from(RETAIL_TABLES.giftCardRedemptions).insert({
      business_id: businessId,
      gift_card_id: input.cardId,
      sale_id: input.saleId ?? null,
      amount: input.amountToUse,
      redeemed_by: input.userId ?? null,
    });

    updatedCard = {
      id: String(dbCard.id),
      code: String(dbCard.code),
      recipientName: String(dbCard.recipient_name ?? ""),
      initialBalance: Number(dbCard.initial_balance ?? 0),
      remainingBalance: rem,
      paymentMethod: (dbCard.payment_method as GiftCardRecord["paymentMethod"]) || "Cash",
      status: nextStatus,
      createdAt: String(dbCard.created_at ?? new Date().toISOString()),
    };
  } else if (fetchErr && !isMissingRelationError(fetchErr)) {
    throw fetchErr;
  }

  return updatedCard;
}

export async function createShopPromotion(
  businessId: string,
  input: Omit<ShopPromoRecord, "id" | "createdAt"> & { userId?: string | null },
): Promise<ShopPromoRecord> {
  await assertActiveBusinessSubscription(businessId);
  const promo: ShopPromoRecord = {
    id: `promo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: input.name.trim(),
    promoType: input.promoType,
    value: input.value,
    scope: input.scope,
    scopeLabel: input.scopeLabel,
    schedule: input.schedule,
    timeWindow: input.timeWindow.trim(),
    active: input.active,
    createdAt: new Date().toISOString(),
  };

  const extra = await readExtra(businessId);
  const existing = Array.isArray(extra.shop_promos) ? (extra.shop_promos as ShopPromoRecord[]) : [];
  await writeExtraPatch(businessId, { shop_promos: [promo, ...existing] });

  const dyn = db as unknown as { from: (t: string) => any };
  const { data, error } = await dyn
    .from(RETAIL_TABLES.shopPromotions)
    .insert({
      business_id: businessId,
      name: promo.name,
      promo_type: promo.promoType,
      value: promo.value,
      scope: promo.scope,
      scope_label: promo.scopeLabel,
      schedule: promo.schedule,
      time_window: promo.timeWindow || null,
      active: promo.active,
      created_by: input.userId ?? null,
    })
    .select("*")
    .maybeSingle();

  if (error && !isMissingRelationError(error)) {
    throw error;
  }
  if (data?.id) {
    return { ...promo, id: String(data.id) };
  }
  return promo;
}

export async function toggleShopPromotion(businessId: string, promoId: string, active: boolean) {
  await assertActiveBusinessSubscription(businessId);
  const extra = await readExtra(businessId);
  const existing = Array.isArray(extra.shop_promos) ? (extra.shop_promos as ShopPromoRecord[]) : [];
  await writeExtraPatch(businessId, {
    shop_promos: existing.map((p) => (p.id === promoId ? { ...p, active } : p)),
  });

  const dyn = db as unknown as { from: (t: string) => any };
  const { error } = await dyn
    .from(RETAIL_TABLES.shopPromotions)
    .update({ active, updated_at: new Date().toISOString() })
    .eq("id", promoId)
    .eq("business_id", businessId);
  if (error && !isMissingRelationError(error)) {
    throw error;
  }
}

export type PromoDealEvaluation = {
  promo: ShopPromoRecord;
  eligible: boolean;
  discountAmount: number;
  pctEquivalent: number;
  reason?: string;
};

export function evaluatePromoDeal(
  promo: ShopPromoRecord,
  lines: SaleItemLine[],
  items: ShopItem[],
): PromoDealEvaluation {
  if (!promo.active) {
    return { promo, eligible: false, discountAmount: 0, pctEquivalent: 0, reason: "Paused" };
  }

  const day = new Date().getDay();
  const isWeekend = day === 0 || day === 6;
  if (promo.schedule === "weekdays" && isWeekend) {
    return {
      promo,
      eligible: false,
      discountAmount: 0,
      pctEquivalent: 0,
      reason: "Weekdays only",
    };
  }
  if (promo.schedule === "weekends" && !isWeekend) {
    return {
      promo,
      eligible: false,
      discountAmount: 0,
      pctEquivalent: 0,
      reason: "Weekends only",
    };
  }

  const cartSubtotal = lines.reduce((s, l) => s + l.qty * l.price, 0);
  if (lines.length === 0 || cartSubtotal <= 0) {
    return {
      promo,
      eligible: false,
      discountAmount: 0,
      pctEquivalent: 0,
      reason: "Add items to order",
    };
  }

  const matchingLines = lines.filter((line) => {
    if (promo.scope === "all") return true;
    const item = items.find((i) => i.id === line.itemId);
    if (promo.scope === "category") {
      return (item?.category ?? "").toLowerCase() === promo.scopeLabel.toLowerCase();
    }
    return line.name.toLowerCase().includes(promo.scopeLabel.toLowerCase());
  });

  if (matchingLines.length === 0) {
    return {
      promo,
      eligible: false,
      discountAmount: 0,
      pctEquivalent: 0,
      reason:
        promo.scope === "category"
          ? `Requires ${promo.scopeLabel} items`
          : `Requires ${promo.scopeLabel}`,
    };
  }

  const matchingSubtotal = matchingLines.reduce((s, l) => s + l.qty * l.price, 0);
  let discountAmount = 0;

  if (promo.promoType === "percent") {
    discountAmount = Math.round((matchingSubtotal * promo.value) / 100);
  } else if (promo.promoType === "amount") {
    discountAmount = Math.min(matchingSubtotal, Math.round(promo.value));
  } else if (promo.promoType === "bxgy") {
    for (const l of matchingLines) {
      const freeUnits = Math.floor(l.qty / 3);
      discountAmount += freeUnits * l.price;
    }
    if (discountAmount <= 0) {
      return {
        promo,
        eligible: false,
        discountAmount: 0,
        pctEquivalent: 0,
        reason: "Add 3 of a matching item",
      };
    }
  }

  if (discountAmount <= 0) {
    return {
      promo,
      eligible: false,
      discountAmount: 0,
      pctEquivalent: 0,
      reason: "Order does not qualify",
    };
  }

  const pctEquivalent = Math.min(
    100,
    Math.max(1, Math.round((discountAmount / cartSubtotal) * 100)),
  );
  return {
    promo,
    eligible: true,
    discountAmount,
    pctEquivalent,
  };
}

export function computePromoMatch(
  promos: ShopPromoRecord[],
  lines: SaleItemLine[],
  items: ShopItem[],
): { promo: ShopPromoRecord; discountAmount: number; pctEquivalent: number } | null {
  let best: { promo: ShopPromoRecord; discountAmount: number; pctEquivalent: number } | null = null;
  for (const promo of promos) {
    const evalRes = evaluatePromoDeal(promo, lines, items);
    if (evalRes.eligible && (!best || evalRes.discountAmount > best.discountAmount)) {
      best = {
        promo: evalRes.promo,
        discountAmount: evalRes.discountAmount,
        pctEquivalent: evalRes.pctEquivalent,
      };
    }
  }
  return best;
}

export function getCustomerPointsMap(ledger: LoyaltyLedgerEntry[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const entry of ledger) {
    if (!entry.customerId) continue;
    map.set(entry.customerId, (map.get(entry.customerId) ?? 0) + entry.points);
  }
  return map;
}
