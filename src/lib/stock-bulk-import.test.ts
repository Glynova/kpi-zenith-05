import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

import {
  autoDetectColumnMapping,
  detectLikelyHeaderRow,
  normalizeBulkImportRows,
  parseDelimitedText,
  parseFlexibleNumber,
  parseSpreadsheetBuffer,
} from "./stock-bulk-import";

describe("stock-bulk-import", () => {
  it("parses CSV, TSV, and semicolon-delimited text with quotes and BOM", () => {
    const csv =
      '\uFEFF"Product Name",Category,"Selling Price",Stock\n"Coffee, Dark",Drinks,"₱1,250.50",15';
    const parsedCsv = parseDelimitedText(csv);
    expect(parsedCsv.delimiter).toBe(",");
    expect(parsedCsv.rows).toEqual([
      ["Product Name", "Category", "Selling Price", "Stock"],
      ["Coffee, Dark", "Drinks", "₱1,250.50", "15"],
    ]);

    const tsv = "Item\tSRP\tQty\nMatcha Latte\t160\t20\nCroissant\t95\t12";
    const parsedTsv = parseDelimitedText(tsv);
    expect(parsedTsv.delimiter).toBe("\t");
    expect(parsedTsv.rows).toHaveLength(3);

    const semi = "Title;Group;Amount;Balance\nSoap Bar;Bath;45;100";
    const parsedSemi = parseDelimitedText(semi);
    expect(parsedSemi.delimiter).toBe(";");
    expect(parsedSemi.rows[1]).toEqual(["Soap Bar", "Bath", "45", "100"]);
  });

  it("parses Excel (.xlsx) workbooks across sheets", () => {
    const wb = XLSX.utils.book_new();
    const sheet1 = XLSX.utils.aoa_to_sheet([
      ["Item Name", "Retail Price", "On Hand"],
      ["Sparkling Water", 35, 60],
      ["Granola Bar", 55, 25],
    ]);
    const sheet2 = XLSX.utils.aoa_to_sheet([["Name"], ["Gift Bag"]]);
    XLSX.utils.book_append_sheet(wb, sheet1, "Catalog");
    XLSX.utils.book_append_sheet(wb, sheet2, "Extras");
    const out = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;

    const parsed = parseSpreadsheetBuffer(out, "catalog.xlsx");
    expect(parsed.fileKind).toBe("excel");
    expect(parsed.sheets.map((s) => s.name)).toEqual(["Catalog", "Extras"]);
    expect(parsed.sheets[0].rows[1]).toEqual(["Sparkling Water", "35", "60"]);
  });

  it("auto-maps unfamiliar column names and headerless lists without blocking", () => {
    const customRows = [
      ["Merchandise", "Unit Price", "Current Stock"],
      ["Notebook A5", "120", "40"],
    ];
    expect(detectLikelyHeaderRow(customRows)).toBe(true);
    const map1 = autoDetectColumnMapping(customRows, true);
    expect(map1[0]).toBe("name");
    expect(map1[1]).toBe("price");
    expect(map1[2]).toBe("stock");

    const headerlessRows = [
      ["Iced Tea", "50", "10"],
      ["Lemonade", "45", "20"],
    ];
    expect(detectLikelyHeaderRow(headerlessRows)).toBe(false);
    const map2 = autoDetectColumnMapping(headerlessRows, false);
    expect(map2[0]).toBe("name");
  });

  it("normalizes unlimited rows, defaults messy optional cells, and deduplicates SKUs", () => {
    const rows: string[][] = [["Product Name", "Price", "Cost", "Stock", "SKU"]];
    for (let i = 1; i <= 2500; i++) {
      rows.push([
        `Item ${i}`,
        i === 1 ? "₱1,200.00" : i === 2 ? "N/A" : String(i * 10),
        i === 2 ? "-5" : "25",
        i === 3 ? "bad" : "8",
        i <= 2 ? "DUP-1" : "",
      ]);
    }
    rows.push(["   ", "99", "10", "5", "EMPTY-NAME"]);

    const columnMap = autoDetectColumnMapping(rows, true);
    const result = normalizeBulkImportRows({
      rows,
      hasHeaderRow: true,
      columnMap,
      existingSkus: ["DUP-1"],
    });

    expect(result.items).toHaveLength(2500);
    expect(result.skippedEmptyNameCount).toBe(1);
    expect(result.items[0].price).toBe(1200);
    expect(result.items[1].price).toBe(0);
    expect(result.items[1].cost).toBe(0);
    expect(result.items[2].stock).toBe(0);
    // DUP-1 already existed, so row 1 got DUP-1-2 and row 2 got DUP-1-3
    expect(result.items[0].sku).toBe("DUP-1-2");
    expect(result.items[1].sku).toBe("DUP-1-3");
    expect(result.duplicateSkuAdjustedCount).toBe(2);
    expect(result.autoSkuCount).toBe(2498);
    expect(new Set(result.items.map((x) => x.sku)).size).toBe(2500);
  });

  it("parses flexible currency strings safely", () => {
    expect(parseFlexibleNumber("PHP 2,499.75")).toBe(2499.75);
    expect(parseFlexibleNumber("unknown", 5)).toBe(5);
    expect(parseFlexibleNumber("-12", 0)).toBe(0);
  });
});
