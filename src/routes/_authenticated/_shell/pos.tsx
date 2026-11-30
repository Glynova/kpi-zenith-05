/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CloudOff,
  Minus,
  Pause,
  Percent,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { db, type Row } from "@/lib/db";
import { useBusiness } from "@/lib/business-context";
import { formatCurrency, todayISO } from "@/lib/format";
import { printReceipt } from "@/lib/receipt";
import {
  enqueueOfflineSale,
  listOfflineSales,
  removeOfflineSale,
  syncOfflineSalesQueue,
  type OfflineSalePayload,
  type OfflineSaleRecord,
} from "@/lib/pos-queue";
import {
  createAndCompletePosSale,
  fetchAvailability,
  orderTotals,
  orderVatBreakdown,
  resolvePrice,
  stockLabel,
  round2,
  validateStatutoryDiscount,
  type StatutoryDiscountRule,
  type CartLine,
} from "@/lib/sales";
import {
  fetchAddonGroups,
  fetchAddonLinks,
  RULE_LABEL,
  type AddonGroup,
  type ChosenAddon,
} from "@/lib/addons";
import { useComponentOptions } from "@/components/made-from-section";
import { optionCost } from "@/components/addon-groups-section";
import { PageHeader } from "@/components/page-header";
import { ImageThumb } from "@/components/image-upload";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { REGEXP_ONLY_DIGITS } from "input-otp";

type PayLine = { method: string; amount: number; tendered?: number };

/** Items that hold their own stock; made-when-sold items, services and non-stock items do not. */
function isStocked(p: Row) {
  if (["service", "non_stock", "digital", "non_stocked_item"].includes(p.inventory_model ?? ""))
    return false;
  return p.track_stock !== false;
}

type OfflineSale = OfflineSalePayload;

function POSPage() {
  const { businessId, business, currency, canWrite, userId, settings, role } = useBusiness();
  const queryClient = useQueryClient();
  const complianceQuery = useQuery({
    queryKey: ["compliance", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await db
        .from("business_compliance")
        .select("jurisdiction,vat_registration_type,statutory_discount_rules")
        .eq("business_id", businessId)
        .maybeSingle();
      if (error) throw error;
      return data as Row | null;
    },
  });

  const [locationId, setLocationId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const [category, setCategory] = useState<string>("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState<string>("");
  const [orderDiscount, setOrderDiscount] = useState(0);
  const [orderDiscountType, setOrderDiscountType] = useState<"amount" | "percent">("amount");
  const [statutoryDiscountType, setStatutoryDiscountType] = useState("");
  const [statutoryBuyerName, setStatutoryBuyerName] = useState("");
  const [statutoryBuyerId, setStatutoryBuyerId] = useState("");
  const [statutoryBuyerTin, setStatutoryBuyerTin] = useState("");
  const [statutoryItemsEligible, setStatutoryItemsEligible] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [managerPin, setManagerPin] = useState("");
  const [approvalPending, setApprovalPending] = useState<OfflineSale | null>(null);
  const [heldOpen, setHeldOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [variantFor, setVariantFor] = useState<Row | null>(null);
  const [addonFor, setAddonFor] = useState<{ product: Row; variant: Row | null } | null>(null);
  const [addonPick, setAddonPick] = useState<Record<string, string[]>>({});
  const [payments, setPayments] = useState<PayLine[]>([{ method: "cash", amount: 0, tendered: 0 }]);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [openingCash, setOpeningCash] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  const taxInclusive = !!settings.tax_inclusive;
  const isPhilippines = complianceQuery.data?.jurisdiction === "PH";
  const taxEnabled =
    complianceQuery.data?.jurisdiction !== "PH" ||
    complianceQuery.data?.vat_registration_type === "vat";
  const defaultTaxRate = taxEnabled ? Number(settings.tax_rate ?? 0) : 0;
  const allowNegative = !!settings.allow_negative_stock;
  const allowedNegativeRoles = (settings.negative_stock_allowed_roles ?? [
    "owner",
    "admin",
    "manager",
    "cashier",
  ]) as string[];
  const methods = (settings.payment_methods as string[] | undefined) ?? ["cash", "card"];
  const discountLimit = Number(settings.discount_limit_percent ?? 100);
  const canOverrideDiscount = role === "owner" || role === "admin" || role === "manager";

  const { data: locations = [] } = useQuery({
    queryKey: ["pos-locations", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data } = await db
        .from("warehouses")
        .select("id,name,is_default")
        .eq("business_id", businessId)
        .order("name");
      return (data ?? []) as Row[];
    },
  });

  useEffect(() => {
    if (!locationId && locations.length) {
      setLocationId((locations.find((l) => l.is_default) ?? locations[0]).id);
    }
  }, [locations, locationId]);

  const { data: register } = useQuery({
    queryKey: ["pos-register", businessId, userId, locationId],
    enabled: !!businessId && !!userId && !!settings.enable_cash_register,
    queryFn: async () => {
      const { data } = await db
        .from("cash_registers")
        .select("*")
        .eq("business_id", businessId)
        .eq("status", "open")
        .eq("assigned_user", userId)
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data ?? null) as Row | null;
    },
  });

  const { data: products = [], isLoading } = useQuery({
    queryKey: ["pos-products", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await db
        .from("products")
        .select(
          "id,name,sku,barcode,selling_price,cost_price,tax_rate,default_tax_type,image_url,category_id,reorder_level,has_variants,inventory_model,track_stock,negative_stock_mode,unit,status,product_variants(id,name,sku,barcode,selling_price,cost_price,status)",
        )
        .eq("business_id", businessId)
        .neq("status", "discontinued")
        .order("name")
        .limit(2000);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });

  const { data: addonGroups = [] } = useQuery({
    queryKey: ["addon-groups", businessId],
    enabled: !!businessId,
    queryFn: () => fetchAddonGroups(businessId!),
  });
  const { data: addonLinks = {} } = useQuery({
    queryKey: ["addon-links", businessId],
    enabled: !!businessId,
    queryFn: () => fetchAddonLinks(businessId!),
  });
  const { data: componentCatalog = [] } = useComponentOptions(businessId);
  const { data: madeFromComponents = [] } = useQuery({
    queryKey: ["pos-made-from-components", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data, error } = await db
        .from("bundle_components")
        .select("bundle_product_id,component_product_id,variant_id")
        .eq("business_id", businessId);
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const shortageComponentsFor = (productId: string) =>
    madeFromComponents
      .filter((component) => component.bundle_product_id === productId)
      .map((component) =>
        componentCatalog.find(
          (option) =>
            option.productId === component.component_product_id &&
            option.variantId === (component.variant_id ?? null),
        ),
      )
      .filter((component) => component && component.onHand <= 0)
      .map((component) => component!.label);
  const groupsFor = (productId: string) =>
    (addonLinks[productId] ?? [])
      .map((id) => addonGroups.find((g) => g.id === id))
      .filter((g): g is AddonGroup => !!g && g.options.length > 0);

  const { data: categories = [] } = useQuery({
    queryKey: ["pos-categories", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data } = await db
        .from("categories")
        .select("id,name")
        .eq("business_id", businessId)
        .order("name");
      return (data ?? []) as Row[];
    },
  });

  const { data: customers = [] } = useQuery({
    queryKey: ["pos-customers", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data } = await db
        .from("customers")
        .select("id,name,type,tax_id,address,price_tier,credit_limit,balance,is_walk_in,status")
        .eq("business_id", businessId)
        .neq("status", "blocked")
        .order("name");
      return (data ?? []) as Row[];
    },
  });

  const { data: priceLists = [] } = useQuery({
    queryKey: ["pos-price-lists", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data } = await db.from("price_lists").select("*").eq("business_id", businessId);
      return (data ?? []) as Row[];
    },
  });

  const { data: availability } = useQuery({
    queryKey: ["pos-availability", businessId, locationId],
    enabled: !!businessId,
    queryFn: () => fetchAvailability(businessId!, locationId || null),
  });

  const { data: held = [] } = useQuery({
    queryKey: ["held-orders", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      const { data } = await db
        .from("held_orders")
        .select("*")
        .eq("business_id", businessId)
        .eq("status", "held")
        .order("created_at", { ascending: false });
      return (data ?? []) as Row[];
    },
  });

  // A reusable walk-in customer means the cashier never has to create one.
  const walkIn = useMemo(() => customers.find((c) => c.is_walk_in), [customers]);
  const customer = useMemo(
    () => customers.find((c) => c.id === customerId) ?? walkIn ?? null,
    [customers, customerId, walkIn],
  );

  const ensureWalkIn = useMutation({
    mutationFn: async () => {
      const { data, error } = await db
        .from("customers")
        .insert({
          business_id: businessId,
          name: "Walk-in Customer",
          type: "walk_in",
          is_walk_in: true,
          status: "active",
        })
        .select("*")
        .single();
      if (error) throw error;
      return data as Row;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pos-customers", businessId] }),
  });

  useEffect(() => {
    if (
      businessId &&
      customers.length >= 0 &&
      !walkIn &&
      !ensureWalkIn.isPending &&
      customers.length > 0
    ) {
      ensureWalkIn.mutate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId, walkIn, customers.length]);

  const avail = (productId: string, variantId?: string | null) =>
    availability ? availability.get(productId, variantId).available : 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== "all" && p.category_id !== category) return false;
      if (!q) return true;
      const variants = (p.product_variants ?? []) as Row[];
      return (
        String(p.name).toLowerCase().includes(q) ||
        String(p.sku ?? "")
          .toLowerCase()
          .includes(q) ||
        String(p.barcode ?? "")
          .toLowerCase()
          .includes(q) ||
        variants.some(
          (v) =>
            String(v.name ?? "")
              .toLowerCase()
              .includes(q) ||
            String(v.sku ?? "")
              .toLowerCase()
              .includes(q) ||
            String(v.barcode ?? "")
              .toLowerCase()
              .includes(q),
        )
      );
    });
  }, [products, search, category]);

  const totals = orderTotals(cart, {
    taxInclusive,
    orderDiscount,
    orderDiscountType,
  });
  const vatBreakdown = orderVatBreakdown(cart, { taxInclusive, orderDiscount, orderDiscountType });

  function openAddons(product: Row, variant: Row | null) {
    // Single-choice groups preselect their first option.
    const pick: Record<string, string[]> = {};
    for (const g of groupsFor(product.id))
      pick[g.id] = g.rule === "pick_any" ? [] : [g.options[0].id!];
    setAddonPick(pick);
    setAddonFor({ product, variant });
  }

  function addToCart(product: Row, variant?: Row | null, addons?: ChosenAddon[]) {
    if (product.has_variants && !variant) {
      setVariantFor(product);
      return;
    }
    if (!addons && groupsFor(product.id).length) {
      setVariantFor(null);
      openAddons(product, variant ?? null);
      return;
    }
    const chosen = addons ?? [];
    const key = `${product.id}::${variant?.id ?? ""}::${chosen
      .map((a) => a.option_id)
      .sort()
      .join(",")}`;
    const stock = avail(product.id, variant?.id ?? null);
    const stocked = isStocked(product);
    const productAllowsNegative =
      product.negative_stock_mode === "allow" ||
      (product.negative_stock_mode !== "block" && allowNegative);
    const roleAllowsNegative = allowedNegativeRoles.includes(role ?? "");
    const existing = cart.find((c) => c.key === key);
    const nextQty = (existing?.quantity ?? 0) + 1;
    if (stocked && settings.track_quantity && nextQty > stock) {
      const negativeQty = nextQty - stock;
      const maxNegativeQty = settings.max_negative_qty;
      if (!roleAllowsNegative) {
        toast.error("Your role is not allowed to sell into negative stock");
        return;
      }
      if (!productAllowsNegative) {
        toast.error("Insufficient stock", {
          description: `${product.name}: ${stock} available at this location.`,
        });
        return;
      }
      if (maxNegativeQty != null && negativeQty > Number(maxNegativeQty)) {
        toast.error("Maximum negative stock exceeded", {
          description: `This sale would leave ${negativeQty} units below zero; the limit is ${maxNegativeQty}.`,
        });
        return;
      }
    }
    if (existing) {
      setCart((c) => c.map((l) => (l.key === key ? { ...l, quantity: nextQty } : l)));
    } else {
      const price = resolvePrice(product, variant, customer, priceLists, 1);
      setCart((c) => [
        ...c,
        {
          key,
          product_id: product.id,
          variant_id: variant?.id ?? null,
          product_name:
            (variant ? `${product.name} — ${variant.name}` : product.name) +
            (chosen.length ? ` (${chosen.map((a) => a.option_name).join(", ")})` : ""),
          sku: variant?.sku ?? product.sku,
          unit: product.unit,
          quantity: 1,
          unit_price: round2(price + chosen.reduce((t, a) => t + a.extra_price, 0)),
          unit_cost:
            Number(variant?.cost_price ?? product.cost_price ?? 0) +
            chosen.reduce((t, a) => t + a.extra_cost, 0),
          addons: chosen,
          discount: 0,
          discount_type: "amount",
          tax_type: product.default_tax_type ?? "VAT",
          tax_rate:
            taxEnabled && (product.default_tax_type ?? "VAT") === "VAT"
              ? Number(product.tax_rate ?? defaultTaxRate)
              : 0,
          available: stock,
          stock_tracked: stocked && !!settings.track_quantity,
          negative_stock_mode: product.negative_stock_mode ?? "inherit",
        },
      ]);
    }
    setVariantFor(null);
    setAddonFor(null);
  }

  function confirmAddons() {
    if (!addonFor) return;
    const chosen: ChosenAddon[] = [];
    for (const g of groupsFor(addonFor.product.id)) {
      const ids = addonPick[g.id] ?? [];
      if (g.rule === "pick1_required" && !ids.length) {
        toast.error(`Choose a ${g.name}`);
        return;
      }
      for (const id of ids) {
        const o = g.options.find((x) => x.id === id);
        if (o)
          chosen.push({
            option_id: id,
            group_name: g.name,
            option_name: o.name,
            extra_price: Number(o.extra_price || 0),
            extra_cost: round2(optionCost(o, componentCatalog)),
          });
      }
    }
    addToCart(addonFor.product, addonFor.variant, chosen);
  }

  function setQty(key: string, qty: number) {
    if (qty <= 0) {
      setCart((c) => c.filter((l) => l.key !== key));
      return;
    }
    const line = cart.find((l) => l.key === key);
    const lineProduct = line ? products.find((p) => p.id === line.product_id) : null;
    if (line && lineProduct && isStocked(lineProduct) && settings.track_quantity) {
      const stock = avail(line.product_id, line.variant_id);
      if (qty > stock) {
        const negativeQty = qty - stock;
        const productAllowsNegative =
          lineProduct.negative_stock_mode === "allow" ||
          (lineProduct.negative_stock_mode !== "block" && allowNegative);
        const roleAllowsNegative = allowedNegativeRoles.includes(role ?? "");
        const maxNegativeQty = settings.max_negative_qty;
        if (!roleAllowsNegative) {
          toast.error("Your role is not allowed to sell into negative stock");
          return;
        }
        if (!productAllowsNegative) {
          toast.error("Insufficient stock", { description: `Only ${stock} available.` });
          return;
        }
        if (maxNegativeQty != null && negativeQty > Number(maxNegativeQty)) {
          toast.error("Maximum negative stock exceeded", {
            description: `This sale would leave ${negativeQty} units below zero; the limit is ${maxNegativeQty}.`,
          });
          return;
        }
      }
    }
    setCart((c) => c.map((l) => (l.key === key ? { ...l, quantity: qty } : l)));
  }

  function handleSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    const q = search.trim().toLowerCase();
    if (!q) return;
    for (const p of products) {
      const variants = (p.product_variants ?? []) as Row[];
      const v = variants.find(
        (x) =>
          String(x.barcode ?? "").toLowerCase() === q || String(x.sku ?? "").toLowerCase() === q,
      );
      if (v) {
        addToCart(p, v);
        setSearch("");
        return;
      }
      if (String(p.barcode ?? "").toLowerCase() === q || String(p.sku ?? "").toLowerCase() === q) {
        addToCart(p);
        setSearch("");
        return;
      }
    }
    if (filtered.length === 1) {
      addToCart(filtered[0]);
      setSearch("");
    }
  }

  const openRegister = useMutation({
    mutationFn: async () => {
      const { error } = await db.from("cash_registers").insert({
        business_id: businessId,
        location_id: locationId || null,
        name: `Till — ${new Date().toLocaleDateString()}`,
        assigned_user: userId,
        opening_cash: openingCash,
        status: "open",
        created_by: userId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setRegisterOpen(false);
      toast.success("Register opened");
      queryClient.invalidateQueries({ queryKey: ["pos-register"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const hold = useMutation({
    mutationFn: async () => {
      if (!cart.length) throw new Error("Cart is empty");
      const { error } = await db.from("held_orders").insert({
        business_id: businessId,
        location_id: locationId || null,
        register_id: register?.id ?? null,
        customer_id: customerId || walkIn?.id || null,
        label: `${cart.length} item(s) · ${formatCurrency(totals.total, currency)}`,
        cart: cart as any,
        meta: {
          orderDiscount,
          orderDiscountType,
          statutoryDiscountType,
          statutoryBuyerName,
          statutoryBuyerId,
          statutoryBuyerTin,
          statutoryItemsEligible,
        },
        held_by: userId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      setCart([]);
      setOrderDiscount(0);
      setStatutoryDiscountType("");
      setStatutoryBuyerName("");
      setStatutoryBuyerId("");
      setStatutoryBuyerTin("");
      toast.success("Order held");
      queryClient.invalidateQueries({ queryKey: ["held-orders", businessId] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const resume = useMutation({
    mutationFn: async (order: Row) => {
      if (order.held_by && order.held_by !== userId) {
        throw new Error("This order was suspended by another cashier.");
      }
      await db.from("held_orders").update({ status: "resumed" }).eq("id", order.id);
      return order;
    },
    onSuccess: (order) => {
      setCart((order.cart ?? []) as CartLine[]);
      setCustomerId(order.customer_id ?? "");
      setOrderDiscount(Number(order.meta?.orderDiscount ?? 0));
      setOrderDiscountType(order.meta?.orderDiscountType ?? "amount");
      setStatutoryDiscountType(order.meta?.statutoryDiscountType ?? "");
      setStatutoryBuyerName(order.meta?.statutoryBuyerName ?? "");
      setStatutoryBuyerId(order.meta?.statutoryBuyerId ?? "");
      setStatutoryBuyerTin(order.meta?.statutoryBuyerTin ?? "");
      setStatutoryItemsEligible(!!order.meta?.statutoryItemsEligible);
      setHeldOpen(false);
      queryClient.invalidateQueries({ queryKey: ["held-orders", businessId] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const paidTotal = round2(payments.reduce((s, p) => s + Number(p.amount || 0), 0));
  const balance = round2(totals.total - paidTotal);

  async function postSale(o: OfflineSale, pin: string | null = null) {
    return createAndCompletePosSale({
      saleId: o.id,
      businessId: businessId!,
      customerId: o.customerId,
      locationId: o.locationId,
      registerId: o.registerId,
      currency,
      taxInclusive,
      saleDate: o.saleDate,
      orderDiscount: o.orderDiscount,
      orderDiscountType: o.orderDiscountType,
      statutoryDiscountType: o.statutoryDiscountType,
      statutoryBuyerName: o.statutoryBuyerName,
      statutoryBuyerId: o.statutoryBuyerId,
      statutoryBuyerTin: o.statutoryBuyerTin,
      statutoryEligibilityConfirmed: o.statutoryItemsEligible,
      lines: o.lines,
      payments: o.payments,
      offline: o.offline,
      pin,
    });
  }

  const [queuedSales, setQueuedSales] = useState<OfflineSaleRecord[]>([]);
  const [syncingQueue, setSyncingQueue] = useState(false);
  const syncing = useRef(false);

  async function reloadOfflineQueue() {
    if (!businessId) return;
    const records = await listOfflineSales(businessId);
    setQueuedSales(records);
  }

  async function runOfflineSync(onlyIds?: string[]) {
    if (!businessId || syncing.current) return;
    syncing.current = true;
    setSyncingQueue(true);
    try {
      const activeRegisterScope = onlyIds ? undefined : (register?.id ?? null);
      const res = await syncOfflineSalesQueue({
        businessId,
        registerId: activeRegisterScope,
        onlyIds,
        postSale: (record) => postSale(record),
        onProgress: () => {
          void reloadOfflineQueue();
        },
      });
      setQueuedSales(res.remaining);
      if (res.sent > 0) {
        toast.success(`${res.sent} offline sale${res.sent > 1 ? "s" : ""} synced`);
        queryClient.invalidateQueries({ queryKey: ["sales"] });
        queryClient.invalidateQueries({ queryKey: ["pos-availability"] });
      }
      if (res.failed > 0 && res.errors[0]) {
        toast.error(
          `${res.failed} offline sale${res.failed > 1 ? "s" : ""} need attention: ${res.errors[0].message}`,
        );
      }
    } finally {
      syncing.current = false;
      setSyncingQueue(false);
    }
  }

  useEffect(() => {
    if (!businessId) return;
    void reloadOfflineQueue();
    if (online) {
      void runOfflineSync();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, businessId, register?.id]);

  const checkout = useMutation({
    mutationFn: async (pin?: string) => {
      let payload = approvalPending;
      if (!payload) {
        if (!cart.length) throw new Error("Cart is empty");
        if (!complianceQuery.data)
          throw new Error("Load the business tax registration before checkout");
        if (
          isPhilippines &&
          ["business", "company", "wholesale", "corporate"].includes(String(customer?.type)) &&
          !String(customer?.tax_id ?? "").trim()
        ) {
          throw new Error("A business buyer TIN is required");
        }
        if (statutoryDiscountType && !isPhilippines) {
          throw new Error("Statutory discount rules are available only for Philippines businesses");
        }
        if (statutoryDiscountType) {
          const rule = complianceQuery.data.statutory_discount_rules?.[statutoryDiscountType] as
            StatutoryDiscountRule | undefined;
          const validationError = validateStatutoryDiscount({
            type: statutoryDiscountType,
            buyerName: statutoryBuyerName,
            buyerId: statutoryBuyerId,
            buyerTin: statutoryBuyerTin,
            rule,
            orderDiscount,
            orderDiscountType,
            eligibleConfirmed: statutoryItemsEligible,
            lines: cart,
          });
          if (validationError) throw new Error(validationError);
        }
        const valid = payments.filter((p) => Number(p.amount) > 0);
        if (paidTotal > totals.total + 0.009) throw new Error("Payments exceed the sale total");
        if (balance > 0.009 && !customerId && !walkIn?.id)
          throw new Error("Select a customer for the unpaid balance");

        payload = {
          id: crypto.randomUUID(),
          businessId: businessId!,
          customerId: customerId || walkIn?.id || null,
          customerName: customer?.name ?? "Walk-in",
          locationId: locationId || null,
          registerId: register?.id ?? null,
          saleDate: todayISO(),
          orderDiscount,
          orderDiscountType,
          statutoryDiscountType: statutoryDiscountType || null,
          statutoryBuyerName: statutoryBuyerName.trim() || null,
          statutoryBuyerId: statutoryBuyerId.trim() || null,
          statutoryBuyerTin: statutoryBuyerTin.trim() || null,
          statutoryItemsEligible,
          lines: cart,
          payments: valid,
          total: totals.total,
        };
      }
      if (!navigator.onLine) {
        await enqueueOfflineSale(payload);
        await reloadOfflineQueue();
        return { offline: true as const };
      }
      if (
        !pin &&
        settings.negative_stock_requires_approval &&
        allowedNegativeRoles.includes(role ?? "") &&
        payload.lines.some((line) => {
          if (!line.stock_tracked || Number(line.quantity) <= Number(line.available ?? 0)) {
            return false;
          }
          const canGoNegative =
            line.negative_stock_mode === "allow" ||
            (line.negative_stock_mode !== "block" && allowNegative);
          const resultingNegativeQty = Number(line.quantity) - Number(line.available ?? 0);
          return (
            canGoNegative &&
            (settings.max_negative_qty == null ||
              resultingNegativeQty <= Number(settings.max_negative_qty))
          );
        })
      ) {
        setApprovalPending(payload);
        setManagerPin("");
        setPinDialogOpen(true);
        return { approvalRequired: true as const };
      }
      let sale: Row;
      try {
        sale = await postSale(payload, pin ?? null);
      } catch (error) {
        const message =
          error && typeof error === "object" && "message" in error
            ? String(error.message)
            : String(error);
        if (!pin && message.toLowerCase().includes("manager approval required")) {
          setApprovalPending(payload);
          setManagerPin("");
          setPinDialogOpen(true);
          return { approvalRequired: true as const };
        }
        throw error;
      }

      const { data: fresh } = await db.from("sales").select("*").eq("id", sale.id).single();
      const { data: items } = await db.from("sale_items").select("*").eq("sale_id", sale.id);
      return {
        sale: (fresh ?? sale) as Row,
        items: (items ?? []) as Row[],
        payments: payload.payments,
      };
    },
    onSuccess: async (res) => {
      if ("approvalRequired" in res) return;
      if ("offline" in res) {
        toast.success("Saved on this device. It will be sent when the internet is back.");
        setCart([]);
        setPayments([{ method: "cash", amount: 0, tendered: 0 }]);
        setOrderDiscount(0);
        setStatutoryDiscountType("");
        setStatutoryBuyerName("");
        setStatutoryBuyerId("");
        setStatutoryBuyerTin("");
        setStatutoryItemsEligible(false);
        setStatutoryDiscountType("");
        setStatutoryBuyerName("");
        setStatutoryBuyerId("");
        setStatutoryBuyerTin("");
        setStatutoryItemsEligible(false);
        setPayOpen(false);
        setPinDialogOpen(false);
        setManagerPin("");
        setApprovalPending(null);
        return;
      }
      const { sale, items, payments: paid } = res;
      try {
        const opened = await printReceipt({
          business,
          sale,
          items,
          payments: paid as any,
          customer,
          cashier: null,
          currency,
          taxName: settings.tax_name ?? "Tax",
          receiptSettings: settings.extra?.receipt_print,
        });
        if (!opened) toast.error("Could not open print preview for this receipt");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not log or print the receipt");
      }
      toast.success(`Sale ${sale.sale_number} completed`);
      setCart([]);
      setPayments([{ method: "cash", amount: 0, tendered: 0 }]);
      setOrderDiscount(0);
      setStatutoryDiscountType("");
      setStatutoryBuyerName("");
      setStatutoryBuyerId("");
      setStatutoryBuyerTin("");
      setPayOpen(false);
      queryClient.invalidateQueries({ queryKey: ["pos-availability"] });
      queryClient.invalidateQueries({ queryKey: ["sales"] });
      searchRef.current?.focus();
    },
    onError: (e: any) => toast.error(e.message ?? "Could not complete the sale"),
  });

  if (!canWrite) {
    return (
      <div className="space-y-6">
        <PageHeader title="Point of Sale" description="Your role cannot record sales." />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!online && (
        <div
          role="status"
          className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm"
        >
          You&apos;re offline. Sales are saved in IndexedDB on this device and synced idempotently
          when the internet returns. Stock shown may be out of date.
        </div>
      )}
      {online && queuedSales.some((q) => q.status === "syncing") && (
        <div role="status" className="rounded-md border border-border bg-muted/40 p-3 text-sm">
          Syncing {queuedSales.length} queued offline sale{queuedSales.length > 1 ? "s" : ""}…
        </div>
      )}
      <PageHeader
        title="Point of Sale"
        description="Scan or search, take payment, print the receipt. Stock leaves through the inventory ledger."
        actions={
          <div className="page-actions w-full sm:w-auto">
            <Select value={locationId} onValueChange={setLocationId}>
              <SelectTrigger className="min-w-0 flex-1 sm:w-44 sm:flex-none">
                <SelectValue placeholder="Location" />
              </SelectTrigger>
              <SelectContent>
                {locations.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="outline" onClick={() => setSyncOpen(true)}>
              <CloudOff className="size-4" /> Sync queue ({queuedSales.length})
            </Button>
            <Button variant="outline" onClick={() => setHeldOpen(true)}>
              <Play className="size-4" /> Held ({held.length})
            </Button>
          </div>
        }
      />

      {settings.enable_cash_register && !register && (
        <Card className="grid grid-cols-1 items-start gap-3 border-dashed p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <p className="text-sm text-muted-foreground">
            No register is open for you. Open one to track cash for this shift.
          </p>
          <Button onClick={() => setRegisterOpen(true)}>Open register</Button>
        </Card>
      )}

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        {/* -------------------------------------------------- catalogue */}
        <div className="min-w-0 space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              autoFocus
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleSearchKey}
              placeholder="Scan a barcode or search name / SKU / variant…"
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={category === "all" ? "default" : "outline"}
              onClick={() => setCategory("all")}
            >
              All
            </Button>
            {categories.map((c) => (
              <Button
                key={c.id}
                size="sm"
                variant={category === c.id ? "default" : "outline"}
                onClick={() => setCategory(c.id)}
              >
                {c.name}
              </Button>
            ))}
          </div>

          <ScrollArea className="h-[calc(100vh-320px)] min-h-64 rounded-xl border p-3">
            {isLoading ? (
              <p className="p-6 text-center text-sm text-muted-foreground">Loading products…</p>
            ) : filtered.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                No products match your search.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {filtered.map((p) => {
                  const stock = avail(p.id);
                  const tone = stockLabel(stock, Number(p.reorder_level ?? 0));
                  const stocked = isStocked(p);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addToCart(p)}
                      className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-3 text-left transition hover:border-primary hover:shadow-sm"
                    >
                      <div className="aspect-square w-full overflow-hidden rounded-md bg-muted">
                        {p.image_url ? (
                          <ImageThumb value={p.image_url} alt={p.name} className="size-full" />
                        ) : (
                          <div className="grid size-full place-items-center text-xs text-muted-foreground">
                            {String(p.name).slice(0, 2).toUpperCase()}
                          </div>
                        )}
                      </div>
                      <span className="line-clamp-2 break-words text-sm font-medium">{p.name}</span>
                      <span className="break-words text-sm font-semibold">
                        {formatCurrency(Number(p.selling_price ?? 0), currency)}
                      </span>
                      {stocked && settings.track_quantity && (
                        <Badge variant={tone.tone} className="w-fit text-[10px]">
                          {tone.label} · {stock}
                        </Badge>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </div>

        {/* -------------------------------------------------------- cart */}
        <Card className="flex h-fit flex-col gap-3 p-4 xl:sticky xl:top-4">
          <div className="flex items-center gap-2">
            <UserRound className="size-4 text-muted-foreground" />
            <Select value={customerId || walkIn?.id || ""} onValueChange={setCustomerId}>
              <SelectTrigger className="min-w-0 flex-1">
                <SelectValue placeholder="Walk-in customer" />
              </SelectTrigger>
              <SelectContent>
                {customers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                    {c.is_walk_in ? " (default)" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Separator />

          <ScrollArea className="max-h-[38vh] min-h-24 pr-2">
            {cart.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">Cart is empty.</p>
            ) : (
              <ul className="space-y-2">
                {cart.map((l) => (
                  <li key={l.key} className="rounded-lg border p-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{l.product_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatCurrency(l.unit_price, currency)} each
                        </p>
                      </div>
                      <Button size="icon" variant="ghost" onClick={() => setQty(l.key, 0)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                    <div className="mt-2 grid grid-cols-[auto_minmax(0,4rem)_auto] items-center gap-2 sm:flex sm:flex-wrap">
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => setQty(l.key, l.quantity - 1)}
                      >
                        <Minus className="size-3" />
                      </Button>
                      <Input
                        className="h-8 w-full min-w-0 text-center sm:w-16"
                        type="number"
                        value={l.quantity}
                        onChange={(e) => setQty(l.key, Number(e.target.value))}
                      />
                      <Button
                        size="icon"
                        variant="outline"
                        onClick={() => setQty(l.key, l.quantity + 1)}
                      >
                        <Plus className="size-3" />
                      </Button>
                      <span className="col-span-3 min-w-0 break-words text-right text-sm font-semibold sm:flex-1">
                        {formatCurrency(
                          l.quantity * l.unit_price - Number(l.discount || 0),
                          currency,
                        )}
                      </span>
                    </div>
                    {["owner", "admin", "manager"].includes(String(role)) && (
                      <div className="mt-2">
                        <Label className="mb-1 block text-[11px] text-muted-foreground">
                          Tax type
                        </Label>
                        <Select
                          value={l.tax_type ?? "VAT"}
                          onValueChange={(taxType) => {
                            const product = products.find((p) => p.id === l.product_id);
                            setCart((current) =>
                              current.map((line) =>
                                line.key === l.key
                                  ? {
                                      ...line,
                                      tax_type: taxType as CartLine["tax_type"],
                                      tax_rate:
                                        taxType === "VAT" && taxEnabled
                                          ? Number(product?.tax_rate ?? defaultTaxRate)
                                          : 0,
                                    }
                                  : line,
                              ),
                            );
                          }}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="VAT">VATable</SelectItem>
                            <SelectItem value="VAT_EXEMPT">VAT-exempt</SelectItem>
                            <SelectItem value="ZERO_RATED">Zero-rated</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {l.available != null && l.available - l.quantity < 0 && (
                      <p role="status" className="mt-2 text-xs font-medium text-destructive">
                        This sale will result in negative stock (−
                        {(l.available - l.quantity) * -1})
                      </p>
                    )}
                    {shortageComponentsFor(l.product_id).map((componentName) => (
                      <p
                        key={componentName}
                        role="status"
                        className="mt-1 text-xs font-medium text-warning"
                      >
                        Component shortage: {componentName}
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </ScrollArea>

          <Separator />

          <div className="space-y-1 text-sm">
            <Row label="Subtotal" value={formatCurrency(totals.subtotal, currency)} />
            <Row label="Discount" value={`-${formatCurrency(totals.discount, currency)}`} />
            <Row
              label={`${settings.tax_name ?? "Tax"}${taxInclusive ? " (incl.)" : ""}`}
              value={formatCurrency(totals.tax, currency)}
            />
            {isPhilippines && cart.length > 0 && (
              <div className="space-y-0.5 rounded-md border border-border/60 p-2 text-xs text-muted-foreground">
                <Row label="VATable sales" value={formatCurrency(vatBreakdown.vatable, currency)} />
                <Row label="VAT amount" value={formatCurrency(vatBreakdown.vat, currency)} />
                <Row
                  label="VAT-exempt sales"
                  value={formatCurrency(vatBreakdown.exempt, currency)}
                />
                <Row
                  label="Zero-rated sales"
                  value={formatCurrency(vatBreakdown.zeroRated, currency)}
                />
              </div>
            )}
            <div className="flex items-center justify-between border-t pt-2 text-lg font-semibold">
              <span>Total</span>
              <span>{formatCurrency(totals.total, currency)}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Button variant="outline" onClick={() => hold.mutate()} disabled={!cart.length}>
              <Pause className="size-4" /> Hold
            </Button>
            <Button variant="outline" onClick={() => setDiscountOpen(true)} disabled={!cart.length}>
              <Percent className="size-4" /> Discount
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setCart([]);
                setOrderDiscount(0);
              }}
              disabled={!cart.length}
            >
              <X className="size-4" /> Clear
            </Button>
          </div>
          <Button
            size="lg"
            disabled={!cart.length}
            onClick={() => {
              setPayments([
                { method: methods[0] ?? "cash", amount: totals.total, tendered: totals.total },
              ]);
              setPayOpen(true);
            }}
          >
            Pay {formatCurrency(totals.total, currency)}
          </Button>
        </Card>
      </div>

      {/* ------------------------------------------------ variant picker */}
      <Dialog open={!!variantFor} onOpenChange={(o) => !o && setVariantFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Choose a variant</DialogTitle>
            <DialogDescription>{variantFor?.name}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">
            {((variantFor?.product_variants ?? []) as Row[]).map((v) => {
              const stock = avail(variantFor!.id, v.id);
              return (
                <Button
                  key={v.id}
                  variant="outline"
                  className="h-auto flex-col items-start gap-1 py-3"
                  onClick={() => addToCart(variantFor!, v)}
                >
                  <span className="font-medium">{v.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatCurrency(
                      Number(v.selling_price ?? variantFor?.selling_price ?? 0),
                      currency,
                    )}{" "}
                    · {stock} available
                  </span>
                </Button>
              );
            })}
            {!((variantFor?.product_variants ?? []) as Row[]).length && (
              <p className="text-sm text-muted-foreground">
                No variants defined for this product yet.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* -------------------------------------------------- add-on chooser */}
      <Dialog open={!!addonFor} onOpenChange={(o) => !o && setAddonFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{addonFor?.product.name}</DialogTitle>
            <DialogDescription>Choose options for this item.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {addonFor &&
              groupsFor(addonFor.product.id).map((g) => (
                <div key={g.id} className="space-y-2">
                  <p className="text-sm font-medium">
                    {g.name}{" "}
                    <span className="text-xs text-muted-foreground">{RULE_LABEL[g.rule]}</span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {g.options.map((o) => {
                      const on = (addonPick[g.id] ?? []).includes(o.id!);
                      return (
                        <Button
                          key={o.id}
                          type="button"
                          size="sm"
                          variant={on ? "default" : "outline"}
                          aria-pressed={on}
                          onClick={() =>
                            setAddonPick((cur) => {
                              const ids = cur[g.id] ?? [];
                              const next =
                                g.rule === "pick_any"
                                  ? on
                                    ? ids.filter((x) => x !== o.id)
                                    : [...ids, o.id!]
                                  : on && g.rule === "pick1_optional"
                                    ? []
                                    : [o.id!];
                              return { ...cur, [g.id]: next };
                            })
                          }
                        >
                          {o.name}
                          {Number(o.extra_price) > 0 &&
                            ` +${formatCurrency(Number(o.extra_price), currency)}`}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddonFor(null)}>
              Cancel
            </Button>
            <Button onClick={confirmAddons}>Add to order</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* -------------------------------------------------- order discount */}
      <Dialog open={discountOpen} onOpenChange={setDiscountOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Order discount</DialogTitle>
            <DialogDescription>
              Discounts above {discountLimit}% need a manager. You are signed in as {role}.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {[
              { label: "Staff 10%", v: 10 },
              { label: "Promo 5%", v: 5 },
              { label: "Clear", v: 0 },
            ].map((p) => (
              <Button
                key={p.label}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setOrderDiscountType("percent");
                  setOrderDiscount(p.v);
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
          {isPhilippines && (
            <div className="space-y-2">
              <Label>Statutory discount category</Label>
              <Select
                value={statutoryDiscountType || "none"}
                onValueChange={(value) => {
                  const next = value === "none" ? "" : value;
                  setStatutoryDiscountType(next);
                  if (!next) {
                    setStatutoryBuyerName("");
                    setStatutoryBuyerId("");
                    setStatutoryBuyerTin("");
                    setStatutoryItemsEligible(false);
                    return;
                  }
                  const configured = complianceQuery.data?.statutory_discount_rules?.[next];
                  if (
                    configured &&
                    Number(configured.rate) > 0 &&
                    configured.vat_treatment !== "manual_review"
                  ) {
                    setOrderDiscountType("percent");
                    setOrderDiscount(Number(configured.rate));
                    // SC/PWD sales are VAT-exempt: reclassify VAT lines so the
                    // receipt shows them as VAT-exempt sales with no VAT.
                    if (configured.vat_treatment === "eligible_items_exempt") {
                      setCart((c) =>
                        c.map((line) =>
                          (line.tax_type ?? "VAT") === "VAT"
                            ? { ...line, tax_type: "VAT_EXEMPT", tax_rate: 0 }
                            : line,
                        ),
                      );
                    }
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="senior_citizen">Senior Citizen</SelectItem>
                  <SelectItem value="pwd">Person with Disability (PWD)</SelectItem>
                  <SelectItem value="athlete">Athlete</SelectItem>
                  <SelectItem value="solo_parent">Solo Parent</SelectItem>
                  <SelectItem value="other">Other statutory discount</SelectItem>
                </SelectContent>
              </Select>
              {statutoryDiscountType && (
                <>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Input
                      aria-label="Statutory buyer name"
                      placeholder="Buyer name (required)"
                      value={statutoryBuyerName}
                      onChange={(event) => setStatutoryBuyerName(event.target.value)}
                    />
                    <Input
                      aria-label="Statutory buyer ID number"
                      placeholder="ID number (required)"
                      value={statutoryBuyerId}
                      onChange={(event) => setStatutoryBuyerId(event.target.value)}
                    />
                    <Input
                      aria-label="Statutory buyer TIN"
                      placeholder={
                        complianceQuery.data?.statutory_discount_rules?.[statutoryDiscountType]
                          ?.require_tin === false
                          ? "TIN (if applicable)"
                          : "TIN (required)"
                      }
                      value={statutoryBuyerTin}
                      onChange={(event) => setStatutoryBuyerTin(event.target.value)}
                    />
                  </div>
                  <label className="flex items-start gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={statutoryItemsEligible}
                      onChange={(event) => setStatutoryItemsEligible(event.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I confirm that every item in this sale qualifies for the selected statutory
                      discount and configured VAT treatment.
                    </span>
                  </label>
                  <p className="text-xs text-warning">
                    Confirm the approved discount rate and VAT treatment in the business compliance
                    configuration before checkout.
                  </p>
                </>
              )}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Type</Label>
              <Select
                value={orderDiscountType}
                onValueChange={(v) => setOrderDiscountType(v as any)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="amount">Fixed amount</SelectItem>
                  <SelectItem value="percent">Percentage</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Value</Label>
              <Input
                type="number"
                value={orderDiscount}
                onChange={(e) => setOrderDiscount(Number(e.target.value))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              onClick={() => {
                const pct =
                  orderDiscountType === "percent"
                    ? orderDiscount
                    : totals.subtotal > 0
                      ? (orderDiscount / totals.subtotal) * 100
                      : 0;
                if (pct > discountLimit && !canOverrideDiscount) {
                  toast.error("Manager authorization required for this discount");
                  return;
                }
                setDiscountOpen(false);
              }}
            >
              Apply
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* --------------------------------------------------------- payment */}
      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Take payment</DialogTitle>
            <DialogDescription>
              Total {formatCurrency(totals.total, currency)}. Split across as many methods as you
              need.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {payments.map((p, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Method</Label>
                  <Select
                    value={p.method}
                    onValueChange={(v) =>
                      setPayments((list) =>
                        list.map((x, i) => (i === idx ? { ...x, method: v } : x)),
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {methods.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m.replace(/_/g, " ")}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Amount</Label>
                  <Input
                    type="number"
                    value={p.amount}
                    onChange={(e) =>
                      setPayments((list) =>
                        list.map((x, i) =>
                          i === idx ? { ...x, amount: Number(e.target.value) } : x,
                        ),
                      )
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Tendered</Label>
                  <Input
                    type="number"
                    value={p.tendered ?? ""}
                    onChange={(e) =>
                      setPayments((list) =>
                        list.map((x, i) =>
                          i === idx ? { ...x, tendered: Number(e.target.value) } : x,
                        ),
                      )
                    }
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setPayments((list) => list.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setPayments((list) => [...list, { method: methods[0] ?? "cash", amount: balance }])
              }
            >
              <Plus className="size-4" /> Add payment
            </Button>
          </div>
          <div className="space-y-1 rounded-lg border p-3 text-sm">
            <Row label="Paid" value={formatCurrency(paidTotal, currency)} />
            <Row
              label={balance > 0 ? "Balance due" : "Change"}
              value={formatCurrency(Math.abs(balance) < 0.01 ? 0 : Math.abs(balance), currency)}
            />
            <Row
              label="Status"
              value={balance <= 0.009 ? "Paid" : paidTotal > 0 ? "Partially paid" : "Unpaid"}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => checkout.mutate(undefined)} disabled={checkout.isPending}>
              {checkout.isPending ? "Completing…" : "Complete sale"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pinDialogOpen}
        onOpenChange={(open) => {
          setPinDialogOpen(open);
          if (!open) {
            setManagerPin("");
            setApprovalPending(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Manager approval required</DialogTitle>
            <DialogDescription>
              This sale will make an item’s stock negative. Enter an enrolled manager PIN to approve
              and complete the sale.
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-center py-2">
            <InputOTP
              maxLength={6}
              pattern={REGEXP_ONLY_DIGITS}
              value={managerPin}
              onChange={setManagerPin}
              disabled={checkout.isPending}
              aria-label="Six-digit manager PIN"
            >
              <InputOTPGroup>
                {Array.from({ length: 6 }, (_, index) => (
                  <InputOTPSlot key={index} index={index} />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPinDialogOpen(false)}
              disabled={checkout.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => checkout.mutate(managerPin)}
              disabled={managerPin.length !== 6 || checkout.isPending}
            >
              {checkout.isPending ? "Verifying…" : "Approve & complete sale"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------------------------------------------------- held orders */}
      <Dialog open={heldOpen} onOpenChange={setHeldOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Held orders</DialogTitle>
            <DialogDescription>
              Resume a suspended cart. Only the cashier who held it can resume it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {held.length === 0 && <p className="text-sm text-muted-foreground">Nothing on hold.</p>}
            {held.map((h) => (
              <div key={h.id} className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <p className="text-sm font-medium">{h.label ?? "Held order"}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(h.created_at).toLocaleString()}
                    {h.held_by && h.held_by !== userId ? " · another cashier" : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => resume.mutate(h)}>
                    Resume
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      await db.from("held_orders").update({ status: "cancelled" }).eq("id", h.id);
                      queryClient.invalidateQueries({ queryKey: ["held-orders", businessId] });
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ------------------------------------------------- open register */}
      <Dialog open={registerOpen} onOpenChange={setRegisterOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Open register</DialogTitle>
            <DialogDescription>Count the opening float before your shift starts.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label>Opening cash</Label>
            <Input
              type="number"
              value={openingCash}
              onChange={(e) => setOpeningCash(Number(e.target.value))}
            />
          </div>
          <DialogFooter>
            <Button onClick={() => openRegister.mutate()} disabled={openRegister.isPending}>
              Open register
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* --------------------------------------------- offline sync panel */}
      <Sheet open={syncOpen} onOpenChange={setSyncOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Offline sync status</SheetTitle>
            <SheetDescription>
              Sales saved offline are stored in IndexedDB with a unique sale ID for idempotent
              replay when back online.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
              <div>
                <p className="font-medium">
                  {online ? "Online" : "Offline"} · {queuedSales.length} queued
                </p>
                <p className="text-xs text-muted-foreground">
                  {register ? `Active till: ${register.name}` : "No till scoped"}
                </p>
              </div>
              <Button
                size="sm"
                className="gap-1.5"
                disabled={!online || syncingQueue || queuedSales.length === 0}
                onClick={() => void runOfflineSync(queuedSales.map((q) => q.id))}
              >
                <RefreshCw className={syncingQueue ? "size-3.5 animate-spin" : "size-3.5"} />
                Sync all
              </Button>
            </div>

            {queuedSales.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No offline sales queued on this device.
              </p>
            ) : (
              <div className="space-y-2.5">
                {queuedSales.map((item) => (
                  <div key={item.id} className="space-y-2 rounded-lg border border-border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {item.customerName ?? "Walk-in"} · {item.lines.length} item(s)
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {new Date(item.createdAt).toLocaleString()} ·{" "}
                          {formatCurrency(item.total, currency)}
                        </p>
                      </div>
                      <Badge variant={item.status === "failed" ? "destructive" : "secondary"}>
                        {item.status}
                      </Badge>
                    </div>
                    {item.lastError && <p className="text-xs text-destructive">{item.lastError}</p>}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!online || syncingQueue}
                        onClick={() => void runOfflineSync([item.id])}
                      >
                        Retry
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={syncingQueue}
                        onClick={async () => {
                          await removeOfflineSale(item.id);
                          await reloadOfflineQueue();
                          toast.success("Offline entry discarded");
                        }}
                      >
                        Discard
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between text-muted-foreground">
      <span>{label}</span>
      <span className="font-medium text-foreground">{value}</span>
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/_shell/pos")({
  head: () => ({
    meta: [
      { title: "Point of Sale — Daraven ERP" },
      {
        name: "description",
        content: "Fast counter selling with barcode search, split payments and receipts.",
      },
      { property: "og:title", content: "Point of Sale — Daraven ERP" },
      {
        property: "og:description",
        content: "Fast counter selling with barcode search, split payments and receipts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: POSPage,
});
