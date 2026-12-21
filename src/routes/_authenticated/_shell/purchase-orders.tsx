import { useCallback, useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  Phone,
  Plus,
  Printer,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { GmailComposeDialog } from "@/components/gmail/gmail-compose-dialog";
import { GmailWebDraftLink } from "@/components/gmail/gmail-web-draft-link";
import { PoReceivingInspector } from "@/components/po-receiving-inspector";
import {
  ActionBar,
  BackHeader,
  FilterPills,
  GroupCard,
  IconTile,
  InlineAddButton,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { ReadOnlyUpgradeNotice } from "@/components/subscription-read-only";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { copyRichEmailToClipboard, type RichEmailCopyResult } from "@/lib/email-clipboard";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import { fetchUserGmailStatus, startLovableGmailConnect } from "@/lib/gmail-broker";
import { createPoGmailDraft } from "@/lib/gmail-connector.functions";
import type { GmailConnectorStatus } from "@/lib/gmail-connector.server";
import { buildPurchaseOrderGmailPayload } from "@/lib/gmail-document-payloads";
import { buildGmailWebComposeUrl as buildDirectGmailWebComposeUrl } from "@/lib/gmail-web-compose";
import { canApprovePurchaseOrders } from "@/lib/permissions";
import {
  buildGmailWebComposeUrl,
  buildPurchaseOrderPrintHtml,
  buildSupplierTelHref,
  formatPurchaseOrderSummaryText,
  isPoOutreachUnlocked,
  isPoReceivable,
  isValidSupplierEmail,
  poFilterMatches,
  poStatusLabel,
  poStatusTone,
  resolvePoOutreachDraftAction,
  resolveUnitConversionFactor,
  type PoFilterBucket,
  type PoOutreachDraftAction,
  type ReceivingInspectionLineComputed,
} from "@/lib/po-workflow";
import { printHtmlDocument } from "@/lib/print-frame";
import { roundMoney2 } from "@/lib/recipes-bom";
import { useShopStore, type ShopPurchaseOrder } from "@/lib/shop-store";
import { SUBSCRIPTION_READ_ONLY_ERROR, useWorkspaceWriteAccess } from "@/lib/subscription-guard";
import { unitsFor } from "@/lib/units";
import { cn } from "@/lib/utils";

export type PurchaseOrdersSearch = {
  po?: string;
  gmail_ready?: "1" | "pending";
};

export const Route = createFileRoute("/_authenticated/_shell/purchase-orders")({
  validateSearch: (search: Record<string, unknown>): PurchaseOrdersSearch => {
    const out: PurchaseOrdersSearch = {};
    if (typeof search.po === "string" && search.po.trim()) {
      out.po = search.po.trim();
    }
    if (search.gmail_ready === "1" || search.gmail_ready === "pending") {
      out.gmail_ready = search.gmail_ready;
    }
    return out;
  },
  component: OrdersToSuppliersPage,
});

type DraftPoLine = {
  key: string;
  itemId: string;
  qty: string;
  unit: string;
  unitCost: string;
};

function makeDraftLine(item?: { id: string; sellBy: string; cost: number }): DraftPoLine {
  return {
    key: crypto.randomUUID(),
    itemId: item?.id ?? "",
    qty: "10",
    unit: item?.sellBy || "pcs",
    unitCost: String(item?.cost ?? 0),
  };
}

function PoStageStepper({ po }: { po: ShopPurchaseOrder }) {
  const s = po.rawStatus;
  if (s === "cancelled") {
    return (
      <GroupCard className="flex items-center justify-between gap-3 border-destructive/30 bg-destructive/5 p-4">
        <div>
          <div className="text-sm font-bold text-destructive">Order cancelled</div>
          {po.cancelReason && (
            <div className="mt-0.5 text-xs text-muted-foreground">Reason: {po.cancelReason}</div>
          )}
        </div>
        <StatusPill tone="red">Cancelled</StatusPill>
      </GroupCard>
    );
  }

  const steps = [
    { label: "Requested", done: true },
    {
      label: "Manager Approved",
      done: isPoOutreachUnlocked(s),
    },
    {
      label: "Supplier Confirmed",
      done:
        s === "sent" ||
        s === "partially_received" ||
        s === "received" ||
        s === "closed" ||
        Boolean(po.sentAt),
    },
    {
      label: s === "partially_received" ? "Partial Delivery" : "Received",
      done: s === "partially_received" || s === "received" || s === "closed",
    },
  ];

  return (
    <GroupCard className="p-4">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {steps.map((step, index) => (
          <div
            key={step.label}
            className={cn(
              "flex items-center gap-2 rounded-[10px] border px-3 py-2 text-xs font-bold",
              step.done
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-border bg-muted/40 text-muted-foreground",
            )}
          >
            <span
              className={cn(
                "grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-extrabold",
                step.done ? "bg-emerald-600 text-white" : "bg-muted text-muted-foreground",
              )}
            >
              {step.done ? "✓" : index + 1}
            </span>
            <span className="truncate">{step.label}</span>
          </div>
        ))}
      </div>
    </GroupCard>
  );
}

function openExternalGmailLink(url: string): void {
  if (typeof document === "undefined" || !url.startsWith("https://mail.google.com/")) return;
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function OrdersToSuppliersPage() {
  const navigate = useNavigate();
  const routeSearch = Route.useSearch();
  const {
    state,
    loading,
    updateSupplier,
    createPurchaseOrder,
    approvePurchaseOrder,
    confirmPurchaseOrderWithSupplier,
    cancelPurchaseOrder,
    receivePurchaseOrder,
    formatPhp,
  } = useShopStore();
  const { isReadOnly } = useWorkspaceWriteAccess();

  const [filter, setFilter] = useState<PoFilterBucket>("all");
  const [search, setSearch] = useState("");
  const [selectedPoId, setSelectedPoId] = useState<string | null>(routeSearch.po ?? null);
  const [mode, setMode] = useState<"detail" | "receive">("detail");
  const [openNew, setOpenNew] = useState(false);

  // New PO modal state
  const [supplierId, setSupplierId] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [poNotes, setPoNotes] = useState("");
  const [draftLines, setDraftLines] = useState<DraftPoLine[]>([]);
  const [busy, setBusy] = useState(false);

  // Detail outreach confirmation & cancel confirmation state
  const [confirmExpectedDate, setConfirmExpectedDate] = useState("");
  const [confirmNotes, setConfirmNotes] = useState("");
  const [outreachPoId, setOutreachPoId] = useState<string | null>(null);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  // Per-user Lovable Gmail connector & outreach modals
  const [gmailStatus, setGmailStatus] = useState<GmailConnectorStatus>({
    configured: false,
    connected: false,
    email: null,
    mode: "unconfigured",
    scope: null,
    gatewayConfigured: false,
  });
  const [gmailBusy, setGmailBusy] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);

  const [supplierEmailModalPo, setSupplierEmailModalPo] = useState<ShopPurchaseOrder | null>(null);
  const [pendingEmailDraftAction, setPendingEmailDraftAction] =
    useState<PoOutreachDraftAction | null>(null);
  const [supplierEmailInput, setSupplierEmailInput] = useState("");
  const [supplierEmailError, setSupplierEmailError] = useState<string | null>(null);
  const [savingSupplierEmail, setSavingSupplierEmail] = useState(false);

  const [gmailConnectModalPo, setGmailConnectModalPo] = useState<ShopPurchaseOrder | null>(null);
  const [gmailConnectNotice, setGmailConnectNotice] = useState<string | null>(null);
  const [gmailDialogPo, setGmailDialogPo] = useState<ShopPurchaseOrder | null>(null);
  const [directDraftReady, setDirectDraftReady] = useState<{
    poId: string;
    to: string;
    subject: string;
    bodyText: string;
    bodyHtml: string | null;
    copyStatus: RichEmailCopyResult;
  } | null>(null);
  const [draftReady, setDraftReady] = useState<{
    poId: string;
    gmailDraftUrl: string;
    connectedEmail: string | null;
  } | null>(null);

  const canApprove = canApprovePurchaseOrders(state.businessRole);

  const refreshGmailStatus = useCallback(async () => {
    const next = await fetchUserGmailStatus();
    setGmailStatus(next);
    return next;
  }, []);

  useEffect(() => {
    void refreshGmailStatus();
  }, [refreshGmailStatus]);

  useEffect(() => {
    if (routeSearch.po && state.purchaseOrders.some((p) => p.id === routeSearch.po)) {
      setSelectedPoId(routeSearch.po);
      setMode("detail");
    }
  }, [routeSearch.po, state.purchaseOrders]);

  useEffect(() => {
    if (!routeSearch.gmail_ready) return;
    const readyMode = routeSearch.gmail_ready;
    const returnPoId = routeSearch.po;
    navigate({ to: "/purchase-orders", search: {}, replace: true });
    void refreshGmailStatus().then((statusInfo) => {
      if (readyMode === "1" && statusInfo.connected) {
        toast.success(
          statusInfo.email
            ? `Gmail connected (${statusInfo.email}) via Lovable.`
            : "Gmail connected via Lovable.",
        );
      } else if (readyMode === "pending") {
        const target = returnPoId
          ? (state.purchaseOrders.find((p) => p.id === returnPoId) ?? null)
          : null;
        if (target) {
          setGmailConnectNotice(
            statusInfo.reason ||
              "Google sign-in completed, but Gmail draft permission is not active yet. You can open Gmail web compose directly.",
          );
          setGmailConnectModalPo(target);
        }
      }
    });
  }, [routeSearch.gmail_ready, routeSearch.po, navigate, refreshGmailStatus, state.purchaseOrders]);

  const selectedPo = useMemo(
    () => (selectedPoId ? (state.purchaseOrders.find((p) => p.id === selectedPoId) ?? null) : null),
    [selectedPoId, state.purchaseOrders],
  );

  // Sync outreach editor defaults cleanly when selecting another PO
  if (selectedPo && outreachPoId !== selectedPo.id) {
    setOutreachPoId(selectedPo.id);
    setConfirmExpectedDate(selectedPo.expectedDate?.slice(0, 10) ?? "");
    setConfirmNotes(selectedPo.notes ?? "");
    setConfirmingCancel(false);
    setCancelReason("");
    setDraftReady(null);
  }

  const stageCounts = useMemo(() => {
    const counts: Record<PoFilterBucket, number> = {
      all: state.purchaseOrders.length,
      pending_approval: 0,
      approved: 0,
      sent: 0,
      partially_received: 0,
      received: 0,
    };
    for (const po of state.purchaseOrders) {
      if (poFilterMatches(po.rawStatus, "pending_approval")) counts.pending_approval += 1;
      else if (poFilterMatches(po.rawStatus, "approved")) counts.approved += 1;
      else if (poFilterMatches(po.rawStatus, "sent")) counts.sent += 1;
      else if (poFilterMatches(po.rawStatus, "partially_received")) counts.partially_received += 1;
      else if (poFilterMatches(po.rawStatus, "received")) counts.received += 1;
    }
    return counts;
  }, [state.purchaseOrders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.purchaseOrders.filter((po) => {
      if (!poFilterMatches(po.rawStatus, filter)) return false;
      if (!q) return true;
      return (
        po.poNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.items.some((it) => it.name.toLowerCase().includes(q))
      );
    });
  }, [state.purchaseOrders, filter, search]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Orders to suppliers" backTo="/stock" />
        <ShopLoadingState />
      </PageStage>
    );
  }

  const activeSupplierId = supplierId || state.suppliers[0]?.id || "";
  const activeSupplier = state.suppliers.find((s) => s.id === activeSupplierId);
  const itemLookup = new Map(state.items.map((it) => [it.id, it]));

  function openNewOrderModal() {
    setSupplierId(state.suppliers[0]?.id ?? "");
    setExpectedDate("");
    setPoNotes("");
    setDraftLines([makeDraftLine(state.items[0])]);
    setOpenNew(true);
  }

  function updateDraftLine(key: string, patch: Partial<DraftPoLine>) {
    setDraftLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }

  function handleDraftItemChange(key: string, nextItemId: string) {
    const item = itemLookup.get(nextItemId);
    setDraftLines((prev) =>
      prev.map((l) =>
        l.key === key
          ? {
              ...l,
              itemId: nextItemId,
              unit: item?.sellBy || "pcs",
              unitCost: String(item?.cost ?? 0),
            }
          : l,
      ),
    );
  }

  function handleDraftUnitChange(key: string, nextUnit: string) {
    setDraftLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const item = itemLookup.get(l.itemId);
        const stockUnit = item?.sellBy || "pcs";
        const oldFactor =
          resolveUnitConversionFactor(l.unit, stockUnit, state.unitConversions, l.itemId) ?? 1;
        const newFactor =
          resolveUnitConversionFactor(nextUnit, stockUnit, state.unitConversions, l.itemId) ?? 1;
        const ratio = oldFactor > 0 ? newFactor / oldFactor : 1;
        const scaledCost = roundMoney2((Number(l.unitCost) || 0) * ratio);
        return { ...l, unit: nextUnit, unitCost: String(scaledCost) };
      }),
    );
  }

  const draftGrandTotal = roundMoney2(
    draftLines.reduce(
      (sum, l) => sum + Math.max(0, Number(l.qty) || 0) * Math.max(0, Number(l.unitCost) || 0),
      0,
    ),
  );

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    const sup = state.suppliers.find((s) => s.id === activeSupplierId);
    if (!sup) {
      toast.error("Add a supplier first.");
      return;
    }
    const prepared = draftLines
      .filter((l) => l.itemId && (Number(l.qty) || 0) > 0)
      .map((l) => ({
        itemId: l.itemId,
        qty: Math.max(0.0001, Number(l.qty) || 0),
        unit: l.unit,
        unitCost: Math.max(0, Number(l.unitCost) || 0),
      }));
    if (prepared.length === 0) {
      toast.error("Add at least one item with a quantity above zero.");
      return;
    }

    setBusy(true);
    try {
      const createdId = await createPurchaseOrder({
        supplierId: sup.id,
        items: prepared,
        expectedDate: expectedDate || null,
        notes: poNotes.trim() || null,
      });
      toast.success(`PO submitted for manager approval (${sup.name})`);
      setOpenNew(false);
      if (createdId) {
        setSelectedPoId(createdId);
        setMode("detail");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not create order.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApprovePo(po: ShopPurchaseOrder) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setBusy(true);
    try {
      await approvePurchaseOrder(po.id);
      toast.success(`${po.poNumber} approved. You can now print, email, or call the supplier.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not approve order.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSupplier(po: ShopPurchaseOrder) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setBusy(true);
    try {
      await confirmPurchaseOrderWithSupplier(po.id, {
        expectedDate: confirmExpectedDate || null,
        notes: confirmNotes.trim() || null,
      });
      toast.success(
        po.rawStatus === "approved"
          ? `Supplier stock confirmed for ${po.poNumber}. Ready for receiving.`
          : `Updated confirmation details for ${po.poNumber}.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update order confirmation.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelPo(po: ShopPurchaseOrder) {
    if (isReadOnly) {
      toast.error(SUBSCRIPTION_READ_ONLY_ERROR);
      return;
    }
    setBusy(true);
    try {
      await cancelPurchaseOrder(po.id, cancelReason);
      toast.success(`${po.poNumber} cancelled.`);
      setConfirmingCancel(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel order.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePrintPo(po: ShopPurchaseOrder) {
    const html = buildPurchaseOrderPrintHtml({
      po,
      businessName: state.shopName,
      businessAddress: state.address,
      businessPhone: state.userPhone,
      businessEmail: state.userEmail,
      businessLogoUrl: state.businessLogoUrl,
      currencyCode: state.currencyCode,
    });
    const ok = await printHtmlDocument(html);
    if (!ok) {
      toast.error("Print dialog could not be opened on this device.");
    }
  }

  async function handleCopySummary(po: ShopPurchaseOrder) {
    const text = formatPurchaseOrderSummaryText(po, state.shopName, state.currencyCode);
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied PO summary to clipboard.");
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  }

  async function launchGmailDraftForPo(po: ShopPurchaseOrder) {
    if (!hasConfiguredSupabaseEnv() || !state.businessId) {
      setGmailConnectNotice(
        "Lovable Gmail connector requires a connected cloud workspace. You can open a pre-filled Gmail compose window right away.",
      );
      setGmailConnectModalPo(po);
      return;
    }

    setGmailBusy(true);
    try {
      const res = await createPoGmailDraft({
        data: {
          businessId: state.businessId,
          poId: po.id,
        },
      });

      if (res.ok) {
        setGmailConnectModalPo(null);
        setDraftReady({
          poId: po.id,
          gmailDraftUrl: res.gmailDraftUrl,
          connectedEmail: res.connectedEmail,
        });
        toast.success(`Gmail draft created for ${po.poNumber}.`);
        openExternalGmailLink(res.gmailDraftUrl);
        return;
      }

      if (res.code === "missing_supplier_email") {
        setSupplierEmailInput(po.supplierEmail ?? "");
        setSupplierEmailError(null);
        setSupplierEmailModalPo(po);
        return;
      }

      if (
        res.code === "not_connected" ||
        res.code === "reconnect_required" ||
        res.code === "unconfigured"
      ) {
        await refreshGmailStatus();
        setGmailConnectNotice(res.message);
        setGmailConnectModalPo(po);
        return;
      }

      toast.error(res.message);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not create Gmail draft for this PO.";
      setGmailConnectNotice(message);
      setGmailConnectModalPo(po);
    } finally {
      setGmailBusy(false);
    }
  }

  function buildPoDraftPayload(po: ShopPurchaseOrder) {
    return buildPurchaseOrderGmailPayload({
      po,
      businessName: state.shopName,
      businessAddress: state.address,
      businessPhone: state.userPhone,
      businessEmail: state.userEmail,
      businessLogoUrl: state.businessLogoUrl,
      currencyCode: state.currencyCode,
    });
  }

  function handleRequestPoDraft(po: ShopPurchaseOrder, action: PoOutreachDraftAction) {
    const decision = resolvePoOutreachDraftAction({
      supplierEmail: po.supplierEmail,
      action,
    });
    if (decision.kind === "prompt_email") {
      setPendingEmailDraftAction(action);
      setSupplierEmailInput(po.supplierEmail ?? "");
      setSupplierEmailError(null);
      setSupplierEmailModalPo(po);
      return;
    }
    if (action === "preview") {
      setDirectDraftReady(null);
      setGmailDialogPo(po);
    }
  }

  async function handleSaveSupplierEmail(e: React.FormEvent) {
    e.preventDefault();
    if (!supplierEmailModalPo) return;
    const cleaned = supplierEmailInput.trim();
    if (!isValidSupplierEmail(cleaned)) {
      setSupplierEmailError("Enter a valid supplier email address.");
      return;
    }

    setSavingSupplierEmail(true);
    setSupplierEmailError(null);
    const pendingAction = pendingEmailDraftAction;
    try {
      await updateSupplier(supplierEmailModalPo.supplierId, { email: cleaned });
      const updatedPo: ShopPurchaseOrder = {
        ...supplierEmailModalPo,
        supplierEmail: cleaned,
      };
      toast.success(`Saved email for ${supplierEmailModalPo.supplierName}.`);
      setSupplierEmailModalPo(null);
      setPendingEmailDraftAction(null);

      if (pendingAction === "preview") {
        setDirectDraftReady(null);
        setGmailDialogPo(updatedPo);
        return;
      }

      if (pendingAction === "direct") {
        const payload = buildPoDraftPayload(updatedPo);
        const copyStatus = payload.bodyHtml
          ? await copyRichEmailToClipboard(payload.bodyHtml, payload.bodyText)
          : "failed";
        setDirectDraftReady({
          poId: updatedPo.id,
          to: payload.to,
          subject: payload.subject,
          bodyText: payload.bodyText,
          bodyHtml: payload.bodyHtml,
          copyStatus,
        });
        if (copyStatus === "rich") {
          toast.success("HTML layout copied — click Open draft in Gmail and press Ctrl+V.");
        } else if (copyStatus === "plain") {
          toast.warning("Copied plain text only. Open draft in Gmail to paste.");
        } else {
          toast.info("Supplier email saved. Click Open draft in Gmail to continue.");
        }
        return;
      }

      const latestStatus = await refreshGmailStatus();
      if (!latestStatus.connected) {
        setGmailConnectNotice(latestStatus.reason ?? null);
        setGmailConnectModalPo(updatedPo);
      } else {
        await launchGmailDraftForPo(updatedPo);
      }
    } catch (err) {
      setSupplierEmailError(err instanceof Error ? err.message : "Could not save supplier email.");
    } finally {
      setSavingSupplierEmail(false);
    }
  }

  async function handleConnectGmailWithLovable(po: ShopPurchaseOrder | null) {
    setConnectingGmail(true);
    setGmailConnectNotice(null);
    try {
      const outcome = await startLovableGmailConnect(po?.id ?? null);
      if (outcome.status === "redirected") {
        return;
      }
      if (outcome.status === "connected") {
        setGmailStatus(outcome.statusInfo);
        toast.success(
          outcome.statusInfo.email
            ? `Gmail connected (${outcome.statusInfo.email}) via Lovable.`
            : "Gmail connected via Lovable.",
        );
        if (po) {
          await launchGmailDraftForPo(po);
        } else {
          setGmailConnectModalPo(null);
        }
        return;
      }
      if (outcome.status === "no_grant") {
        if (outcome.statusInfo) setGmailStatus(outcome.statusInfo);
        setGmailConnectNotice(outcome.message);
        return;
      }
      setGmailConnectNotice(outcome.message);
    } finally {
      setConnectingGmail(false);
    }
  }

  async function handlePostReceiving(
    po: ShopPurchaseOrder,
    lines: ReceivingInspectionLineComputed[],
    options: { closeShort: boolean; receiptNotes: string; invoiceRef: string },
  ) {
    await receivePurchaseOrder(po.id, lines, options);
    toast.success(
      options.closeShort
        ? `Posted actuals & closed ${po.poNumber} short.`
        : `Posted delivery actuals for ${po.poNumber}.`,
    );
    setMode("detail");
  }

  // Stage 2: Receiving & Variance Inspection
  if (selectedPo && mode === "receive") {
    return (
      <PoReceivingInspector
        po={selectedPo}
        unitConversions={state.unitConversions}
        formatPhp={formatPhp}
        onBack={() => setMode("detail")}
        onConfirm={(lines, options) => handlePostReceiving(selectedPo, lines, options)}
      />
    );
  }

  // Stage 1: PO Detail, Manager Approval & Supplier Verification
  if (selectedPo) {
    const outreachUnlocked = isPoOutreachUnlocked(selectedPo.rawStatus);
    const receivable = isPoReceivable(selectedPo.rawStatus);
    const telHref = buildSupplierTelHref(selectedPo.supplierPhone);
    const gmailComposeFallbackHref = buildGmailWebComposeUrl(
      selectedPo,
      state.shopName,
      state.currencyCode,
    );
    const canCancel =
      selectedPo.rawStatus !== "received" &&
      selectedPo.rawStatus !== "closed" &&
      selectedPo.rawStatus !== "cancelled";

    return (
      <PageStage size="balanced">
        <BackHeader
          title={`${selectedPo.poNumber} · ${selectedPo.supplierName}`}
          subtitle={`Order date ${selectedPo.date}${selectedPo.expectedDate ? ` · Expected ${selectedPo.expectedDate.slice(0, 10)}` : ""}`}
          onBack={() => {
            setSelectedPoId(null);
            setDirectDraftReady(null);
            setMode("detail");
          }}
          right={
            <StatusPill tone={poStatusTone(selectedPo.rawStatus)}>
              {poStatusLabel(selectedPo.rawStatus)}
            </StatusPill>
          }
        />

        <ReadOnlyUpgradeNotice actionLabel="approve, confirm, cancel, or receive purchase orders" />

        <PoStageStepper po={selectedPo} />

        {/* Manager Approval Gate */}
        {(selectedPo.rawStatus === "pending_approval" || selectedPo.rawStatus === "draft") && (
          <GroupCard className="space-y-3 border-amber-500/35 bg-amber-500/5 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <IconTile tone="amber">
                  <Lock className="size-5" />
                </IconTile>
                <div>
                  <h2 className="font-display text-base font-bold text-foreground">
                    Manager approval required before contacting supplier
                  </h2>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Review requested items and expected costs below. Printing, emailing, calling,
                    and receiving unlock once approved.
                  </div>
                </div>
              </div>
            </div>

            {canApprove ? (
              <ActionBar align="start">
                <PrimaryButton
                  inline
                  disabled={isReadOnly || busy}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  onClick={() => handleApprovePo(selectedPo)}
                >
                  <ShieldCheck className="size-4 shrink-0" />
                  {busy ? "Approving..." : "Approve purchase order"}
                </PrimaryButton>
                <button
                  type="button"
                  disabled={isReadOnly || busy}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  onClick={() => setConfirmingCancel((v) => !v)}
                  className="inline-flex h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] border border-border bg-card px-4 text-sm font-bold text-destructive hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancel PO
                </button>
              </ActionBar>
            ) : (
              <div className="rounded-[10px] border border-border bg-card px-3.5 py-2.5 text-xs font-semibold text-muted-foreground">
                Waiting for an Owner, Admin, or Manager to approve this purchase order.
              </div>
            )}
          </GroupCard>
        )}

        {/* Supplier Verification & Outreach */}
        {outreachUnlocked && selectedPo.rawStatus !== "cancelled" && (
          <GroupCard className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="font-display text-base font-bold text-foreground">
                  Supplier Verification & Outreach
                </h2>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span>Contact: {selectedPo.supplierContact || "Not specified"}</span>
                  <span aria-hidden="true">·</span>
                  <span>Phone: {selectedPo.supplierPhone || "Not saved"}</span>
                  <span aria-hidden="true">·</span>
                  <span>Email: {selectedPo.supplierEmail || "Not saved"}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => handlePrintPo(selectedPo)}
                className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] border border-border bg-card px-3.5 text-sm font-bold text-foreground hover:bg-muted"
              >
                <Printer className="size-4 shrink-0 text-primary" />
                Print / PDF PO
              </button>

              <button
                type="button"
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={() => handleRequestPoDraft(selectedPo, "preview")}
                className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] bg-primary px-3.5 text-sm font-bold text-primary-foreground hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Mail className="size-4 shrink-0" />
                HTML draft
              </button>

              {isValidSupplierEmail(String(selectedPo.supplierEmail ?? "").trim()) &&
              !isReadOnly ? (
                (() => {
                  const directPayload = buildPoDraftPayload(selectedPo);
                  return (
                    <GmailWebDraftLink
                      to={directPayload.to}
                      subject={directPayload.subject}
                      body={directPayload.bodyText}
                      bodyHtml={directPayload.bodyHtml}
                      label="Draft in Gmail"
                      variant="outline"
                      size="md"
                      className="h-10 rounded-[10px] px-3.5 text-sm font-bold"
                    />
                  );
                })()
              ) : (
                <button
                  type="button"
                  disabled={isReadOnly}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                  onClick={() => handleRequestPoDraft(selectedPo, "direct")}
                  className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] border border-border bg-card px-3.5 text-sm font-bold text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <ExternalLink className="size-4 shrink-0 text-primary" />
                  Draft in Gmail
                </button>
              )}

              <button
                type="button"
                onClick={() => handleCopySummary(selectedPo)}
                className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] border border-border bg-card px-3.5 text-sm font-bold text-foreground hover:bg-muted"
              >
                <Copy className="size-4 shrink-0 text-muted-foreground" />
                Copy PO summary
              </button>

              {telHref ? (
                <a
                  href={telHref}
                  className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] border border-border bg-card px-3.5 text-sm font-bold text-foreground hover:bg-muted"
                >
                  <Phone className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  Call {selectedPo.supplierPhone}
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  title="Add a phone number on the Suppliers page"
                  className="inline-flex h-10 shrink-0 cursor-not-allowed items-center gap-2 whitespace-nowrap rounded-[10px] border border-border bg-muted/40 px-3.5 text-sm font-bold text-muted-foreground opacity-70"
                >
                  <Phone className="size-4 shrink-0" />
                  No phone saved
                </button>
              )}
            </div>

            {directDraftReady?.poId === selectedPo.id && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-emerald-800 dark:text-emerald-200">
                    {directDraftReady.copyStatus === "rich"
                      ? `Formatted HTML copied for ${selectedPo.poNumber}`
                      : directDraftReady.copyStatus === "plain"
                        ? `Plain text copied for ${selectedPo.poNumber}`
                        : `Email saved for ${selectedPo.poNumber}`}
                  </div>
                  <div className="mt-0.5 truncate text-muted-foreground">
                    To: {directDraftReady.to} — open Gmail and press Ctrl+V (or Cmd+V) to paste.
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={buildDirectGmailWebComposeUrl({
                      to: directDraftReady.to,
                      subject: directDraftReady.subject,
                      body: directDraftReady.bodyHtml ? undefined : directDraftReady.bodyText,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      if (!directDraftReady.bodyHtml) return;
                      void copyRichEmailToClipboard(
                        directDraftReady.bodyHtml,
                        directDraftReady.bodyText,
                      );
                    }}
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95"
                  >
                    <ExternalLink className="size-3.5 shrink-0" />
                    Open draft in Gmail
                  </a>
                  <button
                    type="button"
                    aria-label="Dismiss copied draft notice"
                    onClick={() => setDirectDraftReady(null)}
                    className="grid size-8 place-items-center rounded-[8px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </div>
            )}

            {draftReady?.poId === selectedPo.id && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-emerald-800 dark:text-emerald-200">
                    Gmail draft ready for {selectedPo.poNumber}
                  </div>
                  <div className="mt-0.5 truncate text-muted-foreground">
                    To: {selectedPo.supplierEmail}
                    {draftReady.connectedEmail ? ` · From: ${draftReady.connectedEmail}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={draftReady.gmailDraftUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] bg-primary px-3 text-xs font-bold text-primary-foreground hover:opacity-95"
                  >
                    <ExternalLink className="size-3.5 shrink-0" />
                    Open draft in Gmail
                  </a>
                  <a
                    href={gmailComposeFallbackHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted"
                  >
                    Web compose
                  </a>
                  <button
                    type="button"
                    aria-label="Dismiss draft notice"
                    onClick={() => setDraftReady(null)}
                    className="grid size-8 place-items-center rounded-[8px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </div>
            )}

            {(selectedPo.rawStatus === "approved" || selectedPo.rawStatus === "sent") && (
              <div className="space-y-3 rounded-[12px] border border-border bg-muted/30 p-3.5">
                <div className="text-xs font-bold text-foreground">
                  Confirm Stock Availability & Delivery Schedule
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Expected Delivery Date
                    </label>
                    <input
                      type="date"
                      value={confirmExpectedDate}
                      onChange={(e) => setConfirmExpectedDate(e.target.value)}
                      className="mt-1 h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Call / Email Confirmation Note
                    </label>
                    <input
                      value={confirmNotes}
                      onChange={(e) => setConfirmNotes(e.target.value)}
                      placeholder="Spoke with rep, stock confirmed, ETA..."
                      className="mt-1 h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={isReadOnly || busy}
                    title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                    onClick={() => handleConfirmSupplier(selectedPo)}
                    className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] bg-primary px-4 text-sm font-bold text-primary-foreground hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckCircle2 className="size-4 shrink-0" />
                    {selectedPo.rawStatus === "approved"
                      ? "Mark supplier confirmed"
                      : "Update confirmation"}
                  </button>
                </div>
              </div>
            )}
          </GroupCard>
        )}

        {/* Inline Cancel Confirmation (replaces window.confirm) */}
        {confirmingCancel && canCancel && (
          <GroupCard className="space-y-3 border-destructive/40 bg-destructive/5 p-4">
            <div className="text-sm font-bold text-destructive">Cancel {selectedPo.poNumber}?</div>
            <input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Optional reason for cancellation"
              className="h-10 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCancelPo(selectedPo)}
                className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-[10px] bg-destructive px-4 text-sm font-bold text-white hover:opacity-95"
              >
                Confirm cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmingCancel(false)}
                className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-[10px] border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted"
              >
                Keep order
              </button>
            </div>
          </GroupCard>
        )}

        {/* Requested Items */}
        <GroupCard className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-3.5 sm:px-5">
            <h2 className="font-display text-base font-bold text-foreground">Requested Items</h2>
            <span className="text-sm font-extrabold tabular-nums text-foreground">
              Total {formatPhp(selectedPo.total)}
            </span>
          </div>
          {selectedPo.items.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              No line items recorded on this purchase order.
            </div>
          ) : (
            selectedPo.items.map((line, idx) => {
              const lineTotal = roundMoney2(line.ordered * line.unitCost);
              const processedCount = line.received + line.damaged + line.rejected;
              return (
                <ListRow
                  key={line.poItemId || `${line.itemId}-${idx}`}
                  title={line.name}
                  subtitle={[
                    `Requested ${line.ordered} ${line.unit}`,
                    `${formatPhp(line.unitCost)}/${line.unit}`,
                    processedCount > 0
                      ? `Accepted ${line.received} ${line.stockUnit}${line.rejected > 0 ? ` · Rejected ${line.rejected}` : ""}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  trailing={
                    <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                      {formatPhp(lineTotal)}
                    </span>
                  }
                />
              );
            })
          )}
        </GroupCard>

        {selectedPo.notes && (
          <GroupCard className="p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Order Notes
            </div>
            <div className="mt-1 whitespace-pre-wrap text-sm text-foreground">
              {selectedPo.notes}
            </div>
          </GroupCard>
        )}

        <ActionBar>
          {canCancel && selectedPo.rawStatus !== "pending_approval" && !confirmingCancel && (
            <button
              type="button"
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setConfirmingCancel(true)}
              className="inline-flex h-11 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] border border-border bg-card px-4 text-sm font-bold text-destructive hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel PO
            </button>
          )}
          {receivable && (
            <PrimaryButton
              inline
              disabled={isReadOnly}
              title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
              onClick={() => setMode("receive")}
            >
              <ClipboardCheck className="size-4 shrink-0" />
              Inspect & receive delivery
            </PrimaryButton>
          )}
        </ActionBar>

        {/* Prompt & Save Supplier Email First */}
        <Dialog
          open={Boolean(supplierEmailModalPo)}
          onOpenChange={(open) => {
            if (!open && !savingSupplierEmail) {
              setSupplierEmailModalPo(null);
              setPendingEmailDraftAction(null);
              setSupplierEmailError(null);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Save supplier email</DialogTitle>
              <DialogDescription>
                {supplierEmailModalPo
                  ? `${supplierEmailModalPo.supplierName} · ${supplierEmailModalPo.poNumber}`
                  : ""}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSaveSupplierEmail} className="space-y-4">
              <div>
                <label
                  htmlFor="po-supplier-email-input"
                  className="text-xs font-semibold text-muted-foreground"
                >
                  Supplier email address
                </label>
                <input
                  id="po-supplier-email-input"
                  type="email"
                  autoFocus
                  required
                  value={supplierEmailInput}
                  onChange={(e) => {
                    setSupplierEmailInput(e.target.value);
                    if (supplierEmailError) setSupplierEmailError(null);
                  }}
                  placeholder="orders@supplier.com"
                  className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-medium text-foreground"
                />
                {supplierEmailError && (
                  <div className="mt-1.5 text-xs font-medium text-destructive">
                    {supplierEmailError}
                  </div>
                )}
              </div>
              <DialogFooter>
                <button
                  type="button"
                  disabled={savingSupplierEmail}
                  onClick={() => {
                    setSupplierEmailModalPo(null);
                    setPendingEmailDraftAction(null);
                  }}
                  className="inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted disabled:opacity-50"
                >
                  Cancel
                </button>
                <PrimaryButton inline type="submit" disabled={savingSupplierEmail}>
                  {savingSupplierEmail ? "Saving..." : "Save & continue"}
                </PrimaryButton>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        {/* Lovable Broker Gmail Connect & Web Compose Fallback */}
        <Dialog
          open={Boolean(gmailConnectModalPo)}
          onOpenChange={(open) => {
            if (!open && !connectingGmail && !gmailBusy) {
              setGmailConnectModalPo(null);
              setGmailConnectNotice(null);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Connect Gmail</DialogTitle>
              <DialogDescription>
                {gmailConnectModalPo
                  ? `${gmailConnectModalPo.poNumber} · ${gmailConnectModalPo.supplierEmail ?? "Supplier"}`
                  : ""}
              </DialogDescription>
            </DialogHeader>

            {gmailConnectNotice && (
              <div className="rounded-[10px] border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
                {gmailConnectNotice}
              </div>
            )}

            <DialogFooter className="sm:justify-between">
              <a
                href={
                  gmailConnectModalPo
                    ? buildGmailWebComposeUrl(
                        gmailConnectModalPo,
                        state.shopName,
                        state.currencyCode,
                      )
                    : "https://mail.google.com/mail/?view=cm&fs=1"
                }
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setGmailConnectModalPo(null)}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted"
              >
                <ExternalLink className="size-4 shrink-0 text-primary" />
                Open in Gmail web compose
              </a>

              <PrimaryButton
                inline
                type="button"
                disabled={connectingGmail || gmailBusy}
                onClick={() => handleConnectGmailWithLovable(gmailConnectModalPo)}
              >
                {connectingGmail ? (
                  <Loader2 className="size-4 shrink-0 animate-spin" />
                ) : (
                  <Mail className="size-4 shrink-0" />
                )}
                {connectingGmail ? "Connecting..." : "Connect Gmail with Lovable"}
              </PrimaryButton>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </PageStage>
    );
  }

  /* PO List View */
  return (
    <PageStage size="balanced">
      <BackHeader
        title="Orders to suppliers"
        backTo="/stock"
        right={
          <InlineAddButton
            label="New order"
            disabled={isReadOnly}
            title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
            onClick={openNewOrderModal}
          />
        }
      />

      <ReadOnlyUpgradeNotice actionLabel="create or receive supplier orders" />

      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="Search by PO number, supplier, or item"
      />

      <div className="flex flex-wrap items-center gap-2">
        <FilterPills<PoFilterBucket>
          singleRow
          value={filter}
          onChange={setFilter}
          options={[
            { id: "all", label: `All (${stageCounts.all})` },
            { id: "pending_approval", label: `Pending (${stageCounts.pending_approval})` },
            { id: "approved", label: `Approved (${stageCounts.approved})` },
            { id: "sent", label: `Confirmed (${stageCounts.sent})` },
            { id: "partially_received", label: `Partial (${stageCounts.partially_received})` },
            { id: "received", label: `Received (${stageCounts.received})` },
          ]}
        />
        <button
          type="button"
          onClick={() => navigate({ to: "/supplier-returns" as never })}
          className="inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[10px] border border-border bg-card px-3.5 py-1.5 text-[13px] font-semibold text-foreground transition hover:border-foreground/25 hover:bg-muted/60 sm:text-sm"
        >
          <RotateCcw className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          Supplier returns
        </button>
      </div>

      {filtered.length === 0 ? (
        <GroupCard className="p-8 text-center">
          <h2 className="font-display text-lg font-bold text-foreground">
            {state.purchaseOrders.length === 0
              ? "No supplier orders yet"
              : "No matching purchase orders"}
          </h2>
          <div className="mt-5 flex justify-center">
            {state.purchaseOrders.length === 0 ? (
              <PrimaryButton
                inline
                disabled={isReadOnly}
                title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                onClick={openNewOrderModal}
              >
                New order
              </PrimaryButton>
            ) : (
              <PrimaryButton
                inline
                variant="white"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                Clear filters
              </PrimaryButton>
            )}
          </div>
        </GroupCard>
      ) : (
        <GroupCard>
          {filtered.map((po) => {
            const tone = poStatusTone(po.rawStatus);
            const iconTone =
              tone === "red"
                ? "red"
                : tone === "green"
                  ? "green"
                  : tone === "blue"
                    ? "blue"
                    : "amber";
            return (
              <ListRow
                key={po.id}
                onClick={() => {
                  setSelectedPoId(po.id);
                  setMode("detail");
                }}
                leading={
                  <IconTile tone={iconTone}>
                    <Truck className="size-5" />
                  </IconTile>
                }
                title={`${po.poNumber} · ${po.supplierName}`}
                subtitle={[
                  po.date,
                  `${po.items.length} ${po.items.length === 1 ? "item" : "items"}`,
                  poStatusLabel(po.rawStatus),
                  po.expectedDate ? `Exp ${po.expectedDate.slice(0, 10)}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={
                  <span className="font-display text-sm font-extrabold tabular-nums text-foreground">
                    {formatPhp(po.total)}
                  </span>
                }
                showChevron
              />
            );
          })}
        </GroupCard>
      )}

      {/* Multi-Item New Purchase Order Modal */}
      {openNew && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-6">
          <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-[20px] border-t border-border bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 shadow-2xl sm:rounded-[16px] sm:border sm:p-5">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted-foreground/25 sm:hidden"
            />
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold text-foreground">New purchase order</h2>
              <button
                type="button"
                onClick={() => setOpenNew(false)}
                aria-label="Close modal"
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-foreground ring-1 ring-border hover:bg-muted sm:size-9 sm:rounded-[10px]"
              >
                <X className="size-5" />
              </button>
            </div>

            {state.suppliers.length === 0 || state.items.length === 0 ? (
              <GroupCard className="p-5 text-center">
                <span className="block text-sm text-muted-foreground">
                  Add a supplier and at least one catalog item before creating a purchase order.
                </span>
              </GroupCard>
            ) : (
              <form onSubmit={handleCreateOrder} className="space-y-4">
                <GroupCard className="space-y-3 p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Supplier
                      </label>
                      <select
                        value={activeSupplierId}
                        onChange={(e) => setSupplierId(e.target.value)}
                        className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                      >
                        {state.suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      {activeSupplier && (
                        <div className="mt-1 truncate text-[11px] text-muted-foreground">
                          {[activeSupplier.phone, activeSupplier.email]
                            .filter(Boolean)
                            .join(" · ") || "No phone/email saved"}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-muted-foreground">
                        Expected Delivery Date
                      </label>
                      <input
                        type="date"
                        value={expectedDate}
                        onChange={(e) => setExpectedDate(e.target.value)}
                        className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm font-semibold text-foreground"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-muted-foreground">
                      Notes / Delivery Instructions
                    </label>
                    <input
                      value={poNotes}
                      onChange={(e) => setPoNotes(e.target.value)}
                      placeholder="Optional delivery instructions or quotation ref"
                      className="mt-1 h-11 w-full rounded-[10px] border border-border bg-input-bg px-3 text-sm text-foreground"
                    />
                  </div>
                </GroupCard>

                <GroupCard className="space-y-3 p-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Requested Items
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        setDraftLines((prev) => [...prev, makeDraftLine(state.items[0])])
                      }
                      className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-[8px] border border-border bg-card px-3 text-xs font-bold text-foreground hover:bg-muted"
                    >
                      <Plus className="size-3.5" />
                      Add item
                    </button>
                  </div>

                  <div className="space-y-3">
                    {draftLines.map((line) => {
                      const prod = itemLookup.get(line.itemId);
                      const unitOpts = unitsFor(
                        prod?.sellBy || "pcs",
                        state.unitConversions,
                        line.itemId,
                      );
                      const lineSub = roundMoney2(
                        (Number(line.qty) || 0) * (Number(line.unitCost) || 0),
                      );
                      return (
                        <div
                          key={line.key}
                          className="grid grid-cols-12 items-end gap-2 rounded-[10px] border border-border bg-muted/30 p-3"
                        >
                          <div className="col-span-12 sm:col-span-5">
                            <label className="text-[11px] font-semibold text-muted-foreground">
                              Item
                            </label>
                            <select
                              value={line.itemId}
                              onChange={(e) => handleDraftItemChange(line.key, e.target.value)}
                              className="mt-1 h-10 w-full rounded-[8px] border border-border bg-input-bg px-2.5 text-sm font-semibold text-foreground"
                            >
                              {state.items.map((it) => (
                                <option key={it.id} value={it.id}>
                                  {it.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="col-span-4 sm:col-span-2">
                            <label className="text-[11px] font-semibold text-muted-foreground">
                              Qty
                            </label>
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              value={line.qty}
                              onChange={(e) => updateDraftLine(line.key, { qty: e.target.value })}
                              className="mt-1 h-10 w-full rounded-[8px] border border-border bg-input-bg px-2.5 text-sm font-bold tabular-nums text-foreground"
                            />
                          </div>

                          <div className="col-span-4 sm:col-span-2">
                            <label className="text-[11px] font-semibold text-muted-foreground">
                              Unit
                            </label>
                            <select
                              value={line.unit}
                              onChange={(e) => handleDraftUnitChange(line.key, e.target.value)}
                              className="mt-1 h-10 w-full rounded-[8px] border border-border bg-input-bg px-2 text-sm font-semibold text-foreground"
                            >
                              {unitOpts.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="col-span-4 sm:col-span-2">
                            <label className="text-[11px] font-semibold text-muted-foreground">
                              Unit cost
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={line.unitCost}
                              onChange={(e) =>
                                updateDraftLine(line.key, { unitCost: e.target.value })
                              }
                              className="mt-1 h-10 w-full rounded-[8px] border border-border bg-input-bg px-2.5 text-sm font-bold tabular-nums text-foreground"
                            />
                          </div>

                          <div className="col-span-12 flex items-center justify-between gap-2 pt-1 sm:col-span-1 sm:justify-end sm:pt-0">
                            <span className="text-xs font-bold tabular-nums text-foreground sm:hidden">
                              Subtotal: {formatPhp(lineSub)}
                            </span>
                            <button
                              type="button"
                              disabled={draftLines.length <= 1}
                              onClick={() =>
                                setDraftLines((prev) => prev.filter((l) => l.key !== line.key))
                              }
                              aria-label="Remove item"
                              className="grid size-10 place-items-center rounded-[8px] border border-border bg-card text-muted-foreground hover:text-destructive disabled:opacity-40"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between border-t border-border pt-3 text-sm tabular-nums">
                    <span className="font-semibold text-muted-foreground">
                      Estimated Order Total (requires manager approval)
                    </span>
                    <span className="font-display text-base font-extrabold text-foreground">
                      {formatPhp(draftGrandTotal)}
                    </span>
                  </div>
                </GroupCard>

                <PrimaryButton
                  type="submit"
                  disabled={isReadOnly || busy}
                  title={isReadOnly ? SUBSCRIPTION_READ_ONLY_ERROR : undefined}
                >
                  {busy ? "Submitting..." : "Submit for manager approval"}
                </PrimaryButton>
              </form>
            )}
          </div>
        </div>
      )}
      {gmailDialogPo &&
        (() => {
          const payload = buildPoDraftPayload(gmailDialogPo);
          return (
            <GmailComposeDialog
              open={Boolean(gmailDialogPo)}
              onOpenChange={(next) => !next && setGmailDialogPo(null)}
              title="Send purchase order"
              description="Formatted PO HTML is copied automatically on open — review below, then click HTML draft to open Gmail and paste (Ctrl+V / Cmd+V)."
              initialTo={payload.to}
              initialSubject={payload.subject}
              initialBodyText={payload.bodyText}
              initialBodyHtml={payload.bodyHtml}
              documentLabel={payload.documentLabel}
              autoCopyOnOpen
            />
          );
        })()}
    </PageStage>
  );
}
