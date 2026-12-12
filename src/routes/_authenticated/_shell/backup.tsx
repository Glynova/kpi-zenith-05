import { createFileRoute } from "@tanstack/react-router";
import { Download, FileJson, FileSpreadsheet, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { csvTextCell } from "@/lib/csv-escape";
import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { useShopStore } from "@/lib/shop-store";

export const Route = createFileRoute("/_authenticated/_shell/backup")({
  component: BackupExportPage,
});

function BackupExportPage() {
  const { state, loading } = useShopStore();

  if (loading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Back up and export" backTo="/settings" />
        <ShopLoadingState label="Preparing shop data..." />
      </PageStage>
    );
  }

  function downloadFile(content: string, filename: string, mime: string) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${filename}`);
  }

  function downloadCsvBackup(what: "items" | "sales" | "all") {
    const lines: string[] = [];

    if (what === "items" || what === "all") {
      lines.push("SECTION,Name,Category,Price,Cost,Stock,LowAlert,Barcode");
      for (const it of state.items) {
        lines.push(
          `ITEM,${csvTextCell(it.name)},${csvTextCell(it.category)},${it.price},${it.cost},${it.stock},${it.lowStockAlert},${csvTextCell(it.barcode)}`,
        );
      }
    }
    if (what === "sales" || what === "all") {
      lines.push("SECTION,Receipt,Time,Customer,Method,Total,Status");
      for (const s of state.sales) {
        lines.push(
          `SALE,${csvTextCell(s.receiptNo)},${csvTextCell(s.timeLabel)},${csvTextCell(s.customerName)},${csvTextCell(s.method)},${s.total},${csvTextCell(s.status)}`,
        );
      }
    }

    downloadFile(
      lines.join("\n"),
      `daraven-${state.onlineStoreSlug || "shop"}-${what}-backup.csv`,
      "text/csv;charset=utf-8",
    );
  }

  function downloadFullJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      shopName: state.shopName,
      businessId: state.businessId,
      categories: state.categories,
      items: state.items,
      customers: state.customers,
      suppliers: state.suppliers,
      sales: state.sales,
      invoices: state.invoices,
      bills: state.bills,
      expenses: state.expenses,
      recipes: state.recipes,
    };
    downloadFile(
      JSON.stringify(payload, null, 2),
      `daraven-${state.onlineStoreSlug || "shop"}-full-backup.json`,
      "application/json;charset=utf-8",
    );
  }

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Back up and export"
        subtitle="Download a complete copy of your items, customers, sales, and cash records."
        backTo="/settings"
      />

      <div className="shop-navy-card flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
        <div className="flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-[14px] bg-white/15 text-[#5EE0B5]">
            <ShieldCheck className="size-6" />
          </span>
          <div>
            <p className="font-display text-lg font-extrabold text-white">Live shop snapshot</p>
            <p className="text-xs text-white/75">
              {state.items.length} items · {state.sales.length} sales · {state.customers.length}{" "}
              customers · {state.expenses.length} expenses
            </p>
          </div>
        </div>
        <StatusPill tone="green">Ready to export</StatusPill>
      </div>

      <GroupCard>
        <ListRow
          onClick={downloadFullJson}
          leading={
            <IconTile tone="blue">
              <FileJson className="size-5" />
            </IconTile>
          }
          title="Complete shop snapshot (.json)"
          subtitle="Items, categories, customers, suppliers, sales, invoices & expenses"
          trailing={<StatusPill tone="blue">Download</StatusPill>}
        />
        <ListRow
          onClick={() => downloadCsvBackup("all")}
          leading={
            <IconTile tone="green">
              <FileSpreadsheet className="size-5" />
            </IconTile>
          }
          title="Full Excel / CSV backup (.csv)"
          subtitle="Items, stock counts & completed sales"
          trailing={<StatusPill tone="green">Download</StatusPill>}
        />
        <ListRow
          onClick={() => downloadCsvBackup("items")}
          leading={
            <IconTile tone="amber">
              <Download className="size-5" />
            </IconTile>
          }
          title="Items & stock list (.csv)"
          subtitle="Open in Excel or Google Sheets"
          trailing={<StatusPill tone="slate">Download</StatusPill>}
        />
        <ListRow
          onClick={() => downloadCsvBackup("sales")}
          leading={
            <IconTile tone="violet">
              <Download className="size-5" />
            </IconTile>
          }
          title="Sales & receipts (.csv)"
          subtitle="Receipts, payment methods & totals"
          trailing={<StatusPill tone="slate">Download</StatusPill>}
        />
      </GroupCard>

      <GroupCard className="p-4 text-xs leading-relaxed text-muted-foreground">
        Cloud backup recovery buckets (`backups` &amp; `product-images`) sync through your Supabase
        project connection. Local exports above include your currently loaded workspace records.
      </GroupCard>
    </PageStage>
  );
}
