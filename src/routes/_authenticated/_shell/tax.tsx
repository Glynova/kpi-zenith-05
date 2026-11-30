import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Printer } from "lucide-react";
import { toast } from "sonner";

import { typedDb, type Row } from "@/lib/db";
import { csvCell } from "@/lib/csv";
import { printHtmlDocument } from "@/lib/print-frame";
import { buildSlpDat, buildSlsDat } from "@/lib/tax/slsp";
import { useBusiness } from "@/lib/business-context";
import { formatCurrency, todayISO, titleCase } from "@/lib/format";
import { fetchAllQueryRows, usePagination } from "@/lib/pagination";
import { PageHeader } from "@/components/page-header";
import { TablePagination } from "@/components/table-pagination";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/_shell/tax")({
  head: () => ({
    meta: [
      { title: "Tax Records — Daraven ERP" },
      {
        name: "description",
        content: "VAT, exempt, zero-rated and withholding tax records with certificate exports.",
      },
      { property: "og:title", content: "Tax Records — Daraven ERP" },
      {
        property: "og:description",
        content: "VAT, exempt, zero-rated and withholding tax records with certificate exports.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TaxPage,
});

const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
  );

async function printCertificate(c: Row, currency: string) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(c.certificate_number ?? "Certificate")}</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:24px auto;color:#111}h1{font-size:18px}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{border:1px solid #999;padding:6px;font-size:13px;text-align:left}.n{font-size:11px;color:#555;border:1px dashed #999;padding:8px;margin-top:16px}</style></head><body>
<h1>Certificate of Creditable Tax Withheld at Source (${esc(c.form_code)} format)</h1>
<div class="n">Generated from your records in Daraven. This is not a BIR-issued form. Check it against the current official form before filing or giving it to the payee.</div>
<table><tr><th>Period</th><td>${esc(c.period_from)} to ${esc(c.period_to)}</td><th>Certificate no.</th><td>${esc(c.certificate_number)}</td></tr>
<tr><th>Payee</th><td>${esc(c.payee_name)}</td><th>Payee TIN</th><td>${esc(c.payee_tin)}</td></tr>
<tr><th>Payer (withholding agent)</th><td>${esc(c.payer_name)}</td><th>Payer TIN</th><td>${esc(c.payer_tin)}</td></tr></table>
<table><tr><th>ATC</th><th>Income payment</th><th>Amount</th><th>Rate</th><th>Tax withheld</th></tr>
<tr><td>${esc(c.atc)}</td><td>${esc(c.income_description)}</td><td>${esc(formatCurrency(c.taxable_amount, currency))}</td><td>${esc(c.rate)}%</td><td>${esc(formatCurrency(c.withholding_amount, currency))}</td></tr></table>
<p style="margin-top:40px">______________________<br/>Signature over printed name</p>
</body></html>`;
  const printed = await printHtmlDocument(html);
  if (!printed) toast.error("Could not open print preview for this certificate");
}

function TaxPage() {
  const { businessId, currency, canWrite, isAdmin, business } = useBusiness();
  const qc = useQueryClient();
  const [from, setFrom] = useState(todayISO().slice(0, 8) + "01");
  const [to, setTo] = useState(todayISO());
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Row>({});

  const txns = useQuery({
    queryKey: ["tax-txns", businessId, from, to],
    enabled: !!businessId,
    queryFn: async () => {
      if (!businessId) return [];
      return fetchAllQueryRows<Row>((rangeFrom, rangeTo) =>
        typedDb
          .from("tax_transactions")
          .select("*")
          .eq("business_id", businessId)
          .gte("txn_date", from)
          .lte("txn_date", to)
          .order("txn_date", { ascending: false })
          .range(rangeFrom, rangeTo),
      );
    },
  });
  const certs = useQuery({
    queryKey: ["wht", businessId],
    enabled: !!businessId,
    queryFn: async () => {
      if (!businessId) return [];
      return fetchAllQueryRows<Row>((rangeFrom, rangeTo) =>
        typedDb
          .from("withholding_certificates")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .range(rangeFrom, rangeTo),
      );
    },
  });
  const certsPagination = usePagination(certs.data ?? []);
  const txnsPagination = usePagination(txns.data ?? []);

  const summary = (txns.data ?? []).reduce<Record<string, { base: number; tax: number }>>(
    (acc, t) => {
      const k = t.tax_type as string;
      acc[k] ??= { base: 0, tax: 0 };
      acc[k].base += Number(t.taxable_amount);
      acc[k].tax += Number(t.tax_amount);
      return acc;
    },
    {},
  );

  const add = useMutation({
    mutationFn: async () => {
      if (!businessId) throw new Error("Select a business first");
      const base = Number(f.taxable_amount);
      const rate = Number(f.rate);
      if (!f.payer_name || !f.atc || !(base >= 0) || !(rate >= 0))
        throw new Error("Fill in payer, ATC, amount and rate");
      const { error } = await typedDb.from("withholding_certificates").insert({
        business_id: businessId,
        direction: "received",
        payer_name: String(f.payer_name),
        payer_tin: f.payer_tin ? String(f.payer_tin) : null,
        payee_name: business?.name ?? "This business",
        payee_tin: f.payee_tin ? String(f.payee_tin) : null,
        atc: String(f.atc),
        income_description: f.income_description ? String(f.income_description) : null,
        taxable_amount: base,
        rate,
        withholding_amount: Math.round(base * rate) / 100,
        period_from: f.period_from ? String(f.period_from) : from,
        period_to: f.period_to ? String(f.period_to) : to,
        certificate_number: f.certificate_number ? String(f.certificate_number) : null,
        reference: f.reference ? String(f.reference) : null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Withholding recorded");
      setOpen(false);
      setF({});
      qc.invalidateQueries({ queryKey: ["wht", businessId] });
      qc.invalidateQueries({ queryKey: ["tax-txns", businessId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function voidCert(c: Row) {
    const { error } = await typedDb
      .from("withholding_certificates")
      .update({ status: "void" })
      .eq("id", String(c.id));
    if (error) return toast.error(error.message);
    toast.success("Certificate voided");
    qc.invalidateQueries({ queryKey: ["wht", businessId] });
    qc.invalidateQueries({ queryKey: ["tax-txns", businessId] });
  }

  const field = (k: string, label: string, type = "text") => (
    <div>
      <Label className="text-xs">{label}</Label>
      <Input
        className="mt-1.5"
        type={type}
        value={f[k] ?? ""}
        onChange={(e) => setF({ ...f, [k]: e.target.value })}
      />
    </div>
  );

  // BIR-style sales journal for the selected period: one row per posted sale,
  // using the VAT breakdown stored on each sale at checkout.
  async function exportSalesJournal() {
    if (!businessId) return;
    const { data, error } = await typedDb
      .from("sales")
      .select(
        "sale_date,sale_number,status,subtotal,discount,statutory_discount_type,statutory_discount_amount,statutory_buyer_name,statutory_buyer_id,vatable_amount,vat_amount,vat_exempt_amount,zero_rated_amount,total,customer_tin_snapshot,statutory_buyer_tin,customers(name,tax_id)",
      )
      .eq("business_id", businessId)
      .gte("sale_date", from)
      .lte("sale_date", to)
      .neq("status", "draft")
      .order("sale_date")
      .order("sale_number")
      .limit(10000);
    if (error) return toast.error(error.message);
    const header = [
      "Date",
      "Sale No.",
      "Status",
      "Customer",
      "Customer TIN",
      "Gross Sales",
      "Regular Discount",
      "SC/PWD Discount Type",
      "SC/PWD Discount",
      "SC/PWD Name",
      "SC/PWD ID",
      "VATable Sales",
      "VAT Amount",
      "VAT-Exempt Sales",
      "Zero-Rated Sales",
      "Net Payable",
    ];
    const rows = ((data ?? []) as Row[]).map((s) => {
      const stat = Number(s.statutory_discount_amount ?? 0);
      return [
        s.sale_date,
        s.sale_number,
        s.status,
        s.customers?.name ?? "Walk-in",
        s.customer_tin_snapshot ?? s.statutory_buyer_tin ?? s.customers?.tax_id ?? "",
        Number(s.subtotal ?? 0),
        Number((Number(s.discount ?? 0) - stat).toFixed(2)),
        s.statutory_discount_type ?? "",
        stat,
        s.statutory_buyer_name ?? "",
        s.statutory_buyer_id ?? "",
        Number(s.vatable_amount ?? 0),
        Number(s.vat_amount ?? 0),
        Number(s.vat_exempt_amount ?? 0),
        Number(s.zero_rated_amount ?? 0),
        Number(s.total ?? 0),
      ];
    });
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `sales-journal-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // BIR Summary List of Sales (.DAT) for buyers with a TIN in the period.
  async function exportSlsDat() {
    if (!businessId) return;
    const comp = await typedDb
      .from("business_compliance")
      .select("tin,legal_name,trade_name,business_address,rdo_code")
      .eq("business_id", businessId)
      .maybeSingle();
    const c = comp.data;
    if (!c?.tin || !c?.legal_name)
      return toast.error("Add your TIN and registered name in Business Settings first.");
    const { data, error } = await typedDb
      .from("sales")
      .select(
        "vatable_amount,vat_amount,vat_exempt_amount,zero_rated_amount,customer_tin_snapshot,statutory_buyer_tin,status,customers(name,tax_id,address)",
      )
      .eq("business_id", businessId)
      .gte("sale_date", from)
      .lte("sale_date", to)
      .not("status", "in", "(draft,cancelled,voided)")
      .limit(10000);
    if (error) return toast.error(error.message);
    const r = buildSlsDat(
      {
        tin: c.tin,
        registered_name: c.legal_name,
        trade_name: c.trade_name,
        address: c.business_address,
        rdo_code: c.rdo_code,
      },
      ((data ?? []) as Row[]).map((s) => ({
        buyer_tin: s.customer_tin_snapshot ?? s.customers?.tax_id ?? s.statutory_buyer_tin,
        buyer_name: s.customers?.name,
        buyer_address: s.customers?.address,
        vatable_amount: s.vatable_amount,
        vat_amount: s.vat_amount,
        vat_exempt_amount: s.vat_exempt_amount,
        zero_rated_amount: s.zero_rated_amount,
      })),
      to,
    );
    const url = URL.createObjectURL(new Blob([r.content], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${String(c.tin).replace(/\D/g, "").slice(0, 9)}S${to.slice(5, 7)}${to.slice(0, 4)}.DAT`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(
      `SLS file: ${r.buyers} buyer(s)` +
        (r.skipped ? `, ${r.skipped} sale(s) without TIN left out` : ""),
    );
  }

  // BIR Summary List of Purchases (.DAT) for confirmed receipts with supplier TINs.
  async function exportSlpDat() {
    if (!businessId) return;
    const comp = await typedDb
      .from("business_compliance")
      .select("tin,legal_name,trade_name,business_address,rdo_code")
      .eq("business_id", businessId)
      .maybeSingle();
    const c = comp.data;
    if (!c?.tin || !c?.legal_name)
      return toast.error("Add your TIN and registered name in Business Settings first.");

    const [{ data: receipts, error: recErr }, { data: inputTaxRows, error: taxErr }] =
      await Promise.all([
        typedDb
          .from("goods_receipts")
          .select("id,receipt_date,suppliers(name,tax_number,address,city,state)")
          .eq("business_id", businessId)
          .eq("status", "confirmed")
          .gte("receipt_date", from)
          .lte("receipt_date", to)
          .limit(10000),
        typedDb
          .from("tax_transactions")
          .select("source_id,tax_type,taxable_amount,tax_amount,counterparty_name,counterparty_tin")
          .eq("business_id", businessId)
          .eq("direction", "input")
          .gte("txn_date", from)
          .lte("txn_date", to)
          .limit(10000),
      ]);
    if (recErr || taxErr) return toast.error((recErr ?? taxErr)!.message);

    const taxByReceipt = new Map<string, Row[]>();
    const standaloneInput: Row[] = [];
    for (const row of (inputTaxRows ?? []) as Row[]) {
      if (row.source_id) {
        const list = taxByReceipt.get(row.source_id) ?? [];
        list.push(row);
        taxByReceipt.set(row.source_id, list);
      } else {
        standaloneInput.push(row);
      }
    }

    const purchaseEntries = ((receipts ?? []) as Row[]).flatMap((rec) => {
      const taxes = taxByReceipt.get(rec.id) ?? [];
      if (taxes.length === 0) return [];
      const sup = rec.suppliers as Row | null;
      const addr = [sup?.address, sup?.city, sup?.state].filter(Boolean).join(", ");
      return taxes.map((t) => ({
        supplier_tin: t.counterparty_tin ?? sup?.tax_number,
        supplier_name: t.counterparty_name ?? sup?.name,
        supplier_address: addr,
        vat_exempt_amount: t.tax_type === "VAT_EXEMPT" ? Number(t.taxable_amount ?? 0) : 0,
        zero_rated_amount: t.tax_type === "ZERO_RATED" ? Number(t.taxable_amount ?? 0) : 0,
        other_goods_amount: t.tax_type === "VAT" ? Number(t.taxable_amount ?? 0) : 0,
        input_vat_amount: Number(t.tax_amount ?? 0),
      }));
    });

    for (const t of standaloneInput) {
      purchaseEntries.push({
        supplier_tin: t.counterparty_tin,
        supplier_name: t.counterparty_name,
        supplier_address: "",
        vat_exempt_amount: t.tax_type === "VAT_EXEMPT" ? Number(t.taxable_amount ?? 0) : 0,
        zero_rated_amount: t.tax_type === "ZERO_RATED" ? Number(t.taxable_amount ?? 0) : 0,
        other_goods_amount: t.tax_type === "VAT" ? Number(t.taxable_amount ?? 0) : 0,
        input_vat_amount: Number(t.tax_amount ?? 0),
      });
    }

    const r = buildSlpDat(
      {
        tin: c.tin,
        registered_name: c.legal_name,
        trade_name: c.trade_name,
        address: c.business_address,
        rdo_code: c.rdo_code,
      },
      purchaseEntries,
      to,
    );
    const url = URL.createObjectURL(new Blob([r.content], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${String(c.tin).replace(/\D/g, "").slice(0, 9)}P${to.slice(5, 7)}${to.slice(0, 4)}.DAT`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(
      `SLP file: ${r.suppliers} supplier(s)` +
        (r.skipped ? `, ${r.skipped} receipt(s) without supplier TIN left out` : ""),
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tax Records"
        description="Tax recorded automatically when sales and purchases post, plus tax withheld."
        actions={
          <div className="page-actions">
            <Button variant="outline" onClick={() => void exportSalesJournal()}>
              <Download className="size-4" /> Sales journal (CSV)
            </Button>
            <Button variant="outline" onClick={() => void exportSlsDat()}>
              <Download className="size-4" /> BIR SLS (.DAT)
            </Button>
            <Button variant="outline" onClick={() => void exportSlpDat()}>
              <Download className="size-4" /> BIR SLP (.DAT)
            </Button>
            {canWrite && (
              <Button onClick={() => setOpen(true)}>
                <Plus className="size-4" /> Record withholding
              </Button>
            )}
          </div>
        }
      />
      <div className="page-toolbar">
        <div>
          <Label className="text-xs">From</Label>
          <Input
            type="date"
            className="mt-1.5"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div>
          <Label className="text-xs">To</Label>
          <Input
            type="date"
            className="mt-1.5"
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {["VAT", "VAT_EXEMPT", "ZERO_RATED", "WITHHOLDING"].map((k) => (
          <Card key={k}>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{titleCase(k.toLowerCase())}</p>
              <p className="mt-1 text-lg font-semibold tabular-nums">
                {formatCurrency(
                  k === "VAT" || k === "WITHHOLDING" ? summary[k]?.tax : summary[k]?.base,
                  currency,
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                on {formatCurrency(summary[k]?.base, currency)}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Withholding certificates (2307 format)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Period</TableHead>
                  <TableHead>Payer</TableHead>
                  <TableHead>ATC</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead className="text-right">Withheld</TableHead>
                  <TableHead />
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {certsPagination.items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="whitespace-nowrap">
                      {c.period_from} – {c.period_to}
                    </TableCell>
                    <TableCell>
                      {c.payer_name}
                      <div className="text-xs text-muted-foreground">{c.payer_tin}</div>
                    </TableCell>
                    <TableCell>{c.atc}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCurrency(c.taxable_amount, currency)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCurrency(c.withholding_amount, currency)}
                    </TableCell>
                    <TableCell>
                      {c.status === "void" && <Badge variant="secondary">Void</Badge>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Print"
                        onClick={() => void printCertificate(c, currency)}
                      >
                        <Printer className="size-4" />
                      </Button>
                      {isAdmin && c.status !== "void" && (
                        <Button variant="ghost" size="sm" onClick={() => voidCert(c)}>
                          Void
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {!certs.data?.length && (
                  <TableRow>
                    <TableCell colSpan={7} className="text-muted-foreground">
                      No certificates recorded.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <TablePagination
            total={certsPagination.total}
            page={certsPagination.page}
            pageSize={certsPagination.pageSize}
            onPageChange={certsPagination.setPage}
            onPageSizeChange={certsPagination.setPageSize}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Tax entries</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Reference</TableHead>
                  <TableHead>Customer / party</TableHead>
                  <TableHead className="text-right">Base</TableHead>
                  <TableHead className="text-right">Tax</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {txnsPagination.items.map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>{t.txn_date}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{titleCase(String(t.tax_type).toLowerCase())}</Badge>
                    </TableCell>
                    <TableCell>
                      {t.reference}
                      <div className="text-xs text-muted-foreground">
                        {titleCase(String(t.source_type))}
                      </div>
                    </TableCell>
                    <TableCell>{t.counterparty_name ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCurrency(t.taxable_amount, currency)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCurrency(t.tax_amount, currency)}
                    </TableCell>
                  </TableRow>
                ))}
                {!txns.data?.length && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-muted-foreground">
                      No tax entries in this period.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <TablePagination
            total={txnsPagination.total}
            page={txnsPagination.page}
            pageSize={txnsPagination.pageSize}
            onPageChange={txnsPagination.setPage}
            onPageSizeChange={txnsPagination.setPageSize}
          />
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Record tax withheld by a customer</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {field("payer_name", "Customer (payer) *")}
            {field("payer_tin", "Customer TIN")}
            {field("payee_tin", "Your TIN")}
            {field("atc", "ATC code *")}
            {field("income_description", "Income payment")}
            {field("certificate_number", "Certificate no.")}
            {field("taxable_amount", "Amount of payment *", "number")}
            {field("rate", "Rate (%) *", "number")}
            {field("period_from", "Period from", "date")}
            {field("period_to", "Period to", "date")}
            {field("reference", "Invoice / reference")}
          </div>
          <p className="text-xs text-muted-foreground">
            Tax withheld:{" "}
            {formatCurrency(
              ((Number(f.taxable_amount) || 0) * (Number(f.rate) || 0)) / 100,
              currency,
            )}
            . Recorded certificates can't be edited; void and record again to correct.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => add.mutate()} disabled={add.isPending}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
