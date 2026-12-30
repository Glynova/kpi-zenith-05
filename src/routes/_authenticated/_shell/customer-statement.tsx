import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Printer, Receipt, ArrowDownLeft, Users } from "lucide-react";
import { toast } from "sonner";

import { GmailWebDraftLink } from "@/components/gmail/gmail-web-draft-link";
import {
  ActionBar,
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  ShopLoadingState,
  ShopLogoBadge,
  StatusPill,
} from "@/components/shop-ui";
import { buildStatementGmailPayload } from "@/lib/gmail-document-payloads";
import { printHtmlDocument } from "@/lib/print-frame";
import { resolveImageSrc } from "@/lib/storage-images";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/customer-statement")({
  validateSearch: (search: Record<string, unknown>): { customerId?: string } =>
    typeof search.customerId === "string" ? { customerId: search.customerId } : {},
  component: CustomerStatementPage,
});

function CustomerStatementPage() {
  const navigate = useNavigate();
  const { customerId: initialCustomerId } = Route.useSearch();
  const { state, loading, formatPhp } = useShopStore();
  const [selectedId, setSelectedId] = useState(initialCustomerId ?? "");

  const activeCustomer = useMemo(() => {
    if (selectedId) {
      return state.customers.find((c) => c.id === selectedId) ?? state.customers[0] ?? null;
    }
    return state.customers[0] ?? null;
  }, [selectedId, state.customers]);

  const statementEntries = useMemo(() => {
    if (!activeCustomer) return [];
    const nameKey = activeCustomer.name.trim().toLowerCase();

    const saleEntries = state.sales
      .filter((s) => s.customerName.trim().toLowerCase() === nameKey && s.status !== "Refunded")
      .map((s) => ({
        id: `sale-${s.id}`,
        title: s.items[0]?.name
          ? `${s.items[0].name}${s.items.length > 1 ? ` + ${s.items.length - 1} more` : ""}`
          : s.receiptNo,
        dateLabel: `${s.timeLabel} · ${s.status === "Pay later" ? "Pay later" : `Paid ${s.method}`}`,
        amount: s.total,
        unpaid: s.status === "Pay later",
      }));

    const invEntries = state.invoices
      .filter(
        (inv) =>
          inv.status !== "Quotation" &&
          inv.status !== "Void" &&
          (inv.customerId === activeCustomer.id ||
            inv.customerName.trim().toLowerCase() === nameKey),
      )
      .map((inv) => ({
        id: `inv-${inv.id}`,
        title: `${inv.invoiceNumber} · ${inv.items[0]?.name ?? "Invoice"}`,
        dateLabel: `${inv.issuedDate} · ${inv.status}`,
        amount:
          inv.status === "Partially Paid"
            ? Math.max(0, inv.amount - Number(inv.paid ?? 0))
            : inv.amount,
        unpaid: inv.status === "Unpaid" || inv.status === "Partially Paid" || inv.status === "Late",
      }));

    return [...invEntries, ...saleEntries];
  }, [activeCustomer, state.sales, state.invoices]);

  const statementGmailPayload = useMemo(() => {
    if (!activeCustomer) return null;
    return buildStatementGmailPayload({
      customerName: activeCustomer.name,
      customerEmail: activeCustomer.email ?? "",
      balanceOwed: activeCustomer.balanceOwed,
      daysOverdue: activeCustomer.daysOverdue,
      businessName: state.shopName || "Daraven Shop",
      currencyCode: state.currencyCode,
      entries: statementEntries.map(({ title, dateLabel, amount, unpaid }) => ({
        title,
        dateLabel,
        amount,
        unpaid,
      })),
    });
  }, [activeCustomer, state.shopName, state.currencyCode, statementEntries]);

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Customer statement" backTo="/customers" />
        <ShopLoadingState label="Loading statement..." />
      </PageStage>
    );
  }

  async function handlePrintStatement() {
    if (!activeCustomer) return;
    const esc = (v: unknown) =>
      String(v ?? "").replace(
        /[&<>"]/g,
        (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c,
      );

    const rowsHtml = statementEntries
      .map(
        (entry) => `<tr>
          <td><strong>${esc(entry.title)}</strong><br><span style="color:#475569;font-size:12px">${esc(entry.dateLabel)}</span></td>
          <td style="text-align:right;font-weight:700;color:${entry.unpaid ? "#DC2626" : "#0F172A"}">${esc(formatPhp(entry.amount))}</td>
        </tr>`,
      )
      .join("");

    const logoSrc = await resolveImageSrc(state.businessLogoUrl);
    const logoImgHtml = logoSrc
      ? `<img src="${esc(logoSrc)}" alt="${esc(state.shopName || "Shop logo")}" style="height:44px;width:44px;object-fit:contain;border-radius:10px;border:1px solid #E2E8F0;background:#fff;flex-shrink:0" />`
      : "";

    const html = `<!doctype html><html><head><meta charset="utf-8" /><title>Statement - ${esc(activeCustomer.name)}</title>
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" />
      <style>
        body{font-family:'Plus Jakarta Sans',ui-sans-serif,system-ui,sans-serif;color:#0F172A;margin:36px}
        h1{margin:0;font-family:'Montserrat',ui-sans-serif,system-ui,sans-serif;font-size:22px;font-weight:700}
        .head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:2px solid #0F172A;padding-bottom:14px;margin-bottom:18px}
        .brand{display:flex;align-items:center;gap:12px}
        table{width:100%;border-collapse:collapse}
        td{padding:10px 6px;border-bottom:1px solid #E2E8F0;font-size:14px}
      </style></head><body>
      <div class="head">
        <div class="brand">
          ${logoImgHtml}
          <div>
            <h1>${esc(state.shopName || "Daraven Shop")}</h1>
            <div style="color:#475569;font-size:13px">Statement for <strong>${esc(activeCustomer.name)}</strong></div>
          </div>
        </div>
        <div style="text-align:right">
          <div style="color:#475569;font-size:12px">Balance owed</div>
          <div style="font-size:22px;font-weight:700">${esc(formatPhp(activeCustomer.balanceOwed))}</div>
        </div>
      </div>
      <table>${rowsHtml || '<tr><td style="color:#475569">No transactions recorded for this customer yet.</td></tr>'}</table>
      </body></html>`;

    const ok = await printHtmlDocument(html);
    if (!ok) {
      toast.error("Could not open print preview in this browser.");
    }
  }

  return (
    <PageStage size="balanced">
      <BackHeader title="Statement" backTo="/customers" />

      {state.customers.length === 0 || !activeCustomer ? (
        <GroupCard className="space-y-3 p-8 text-center">
          <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary">
            <Users className="size-7" />
          </div>
          <h2 className="font-display text-lg font-extrabold text-foreground">No customers yet</h2>
          <div>
            <PrimaryButton inline onClick={() => navigate({ to: "/customers" })}>
              Go to Customers
            </PrimaryButton>
          </div>
        </GroupCard>
      ) : (
        <>
          <GroupCard className="space-y-3 p-4">
            <label
              htmlFor="statement-customer"
              className="block text-xs font-extrabold uppercase tracking-wide text-muted-foreground"
            >
              Customer
            </label>
            <select
              id="statement-customer"
              value={activeCustomer.id}
              onChange={(e) => setSelectedId(e.target.value)}
              className="h-12 w-full rounded-[16px] border border-border bg-input-bg px-3.5 text-sm font-bold text-foreground focus:border-primary focus:outline-none"
            >
              {state.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.balanceOwed > 0 ? `Owes ${formatPhp(c.balanceOwed)}` : "Paid up"})
                </option>
              ))}
            </select>
          </GroupCard>

          <div className="shop-navy-card flex flex-wrap items-center justify-between gap-3 p-5">
            <div className="flex min-w-0 items-center gap-3">
              <ShopLogoBadge
                logoUrl={state.businessLogoUrl}
                name={state.shopName || "My Shop"}
                size="md"
                inverse
              />
              <dl className="min-w-0">
                <dt className="text-xs font-semibold text-white/75">{activeCustomer.name}</dt>
                <dd className="mt-1 font-display text-2xl font-extrabold text-white tabular-nums">
                  {activeCustomer.balanceOwed > 0
                    ? `Owes ${formatPhp(activeCustomer.balanceOwed)}`
                    : "Paid up"}
                </dd>
              </dl>
            </div>
            <StatusPill tone={activeCustomer.balanceOwed > 0 ? "amber" : "green"}>
              {activeCustomer.daysOverdue > 0
                ? `${activeCustomer.daysOverdue}d overdue`
                : activeCustomer.balanceOwed > 0
                  ? "Balance due"
                  : "Settled"}
            </StatusPill>
          </div>

          <GroupCard>
            {statementEntries.length === 0 ? (
              <div className="p-7 text-center text-sm text-muted-foreground">
                No sales or invoices linked to {activeCustomer.name} yet.
              </div>
            ) : (
              statementEntries.map((entry) => (
                <ListRow
                  key={entry.id}
                  leading={
                    <IconTile tone={entry.unpaid ? "red" : "green"}>
                      <Receipt className="size-5" />
                    </IconTile>
                  }
                  title={entry.title}
                  subtitle={entry.dateLabel}
                  trailing={
                    <span
                      className={`font-display text-sm font-extrabold tabular-nums ${
                        entry.unpaid ? "text-destructive" : "text-foreground"
                      }`}
                    >
                      {formatPhp(entry.amount)}
                    </span>
                  }
                />
              ))
            )}
          </GroupCard>

          <ActionBar>
            <PrimaryButton inline variant="white" onClick={() => void handlePrintStatement()}>
              <Printer className="size-4" />
              Print statement
            </PrimaryButton>
            {statementGmailPayload && (
              <GmailWebDraftLink
                to={statementGmailPayload.to}
                subject={statementGmailPayload.subject}
                body={statementGmailPayload.bodyText}
                bodyHtml={statementGmailPayload.bodyHtml}
                variant="secondary"
                size="lg"
                className="h-12 px-5"
              />
            )}
            {activeCustomer.balanceOwed > 0 && (
              <PrimaryButton inline onClick={() => navigate({ to: "/receivables" })}>
                <ArrowDownLeft className="size-4" />
                Collect {formatPhp(activeCustomer.balanceOwed)}
              </PrimaryButton>
            )}
          </ActionBar>
        </>
      )}
    </PageStage>
  );
}
