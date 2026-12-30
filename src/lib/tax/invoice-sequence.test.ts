import { describe, expect, it } from "vitest";

import {
  ensureUniqueSequentialSalesNumbers,
  resolveNextSequentialInvoiceNumber,
} from "./reporting";

describe("sequential non-resettable invoice numbering", () => {
  it("formats short 6-digit SI-000001 sequential invoice numbers", () => {
    const first = resolveNextSequentialInvoiceNumber({
      existingReceiptNos: [],
      storedNextSequence: 1,
      highWaterMark: 0,
      prefix: "SI-",
      countryCode: "PH",
    });
    expect(first.invoiceNo).toBe("SI-000001");
    expect(first.seq).toBe(1);
    expect(first.nextSequence).toBe(2);
  });

  it("never resets below storedNextSequence or highWaterMark even when sales list is empty", () => {
    const next = resolveNextSequentialInvoiceNumber({
      existingReceiptNos: [],
      storedNextSequence: 1,
      highWaterMark: 42,
      prefix: "SI-",
      countryCode: "PH",
    });
    expect(next.invoiceNo).toBe("SI-000043");
    expect(next.seq).toBe(43);
    expect(next.nextSequence).toBe(44);
  });

  it("advances past existing highest sequential number and ignores long internal hashes", () => {
    const next = resolveNextSequentialInvoiceNumber({
      existingReceiptNos: [
        "SI-000005",
        "SALE-T11223344556677889900aabbccddeeff-2026-000124",
        "#abc123",
      ],
      storedNextSequence: 2,
      highWaterMark: 3,
      prefix: "SI-",
      countryCode: "PH",
    });
    expect(next.invoiceNo).toBe("SI-000006");
    expect(next.seq).toBe(6);
    expect(next.nextSequence).toBe(7);
  });

  it("deduplicates colliding receipt numbers and replaces long/hash IDs with unique SI numbers", () => {
    const { sales, highestSeq } = ensureUniqueSequentialSalesNumbers(
      [
        {
          id: "s1",
          receiptNo: "SI-000001",
          createdAt: "2026-12-10T01:00:00Z",
        },
        {
          id: "s2",
          receiptNo: "SI-000001",
          createdAt: "2026-12-10T02:00:00Z",
        },
        {
          id: "s3",
          receiptNo: "SALE-T11223344556677889900aabbccddeeff-2026-000124",
          createdAt: "2026-12-10T03:00:00Z",
        },
        {
          id: "s4",
          receiptNo: "#deadbeef",
          createdAt: "2026-12-10T04:00:00Z",
        },
      ],
      { prefix: "SI-", countryCode: "PH" },
    );

    const receiptNos = sales.map((s) => s.receiptNo);
    expect(new Set(receiptNos).size).toBe(4);
    expect(receiptNos).toEqual(["SI-000001", "SI-000002", "SI-000003", "SI-000004"]);
    expect(highestSeq).toBe(4);
  });

  it("leaves offline queued sales untouched while still keeping online numbers unique", () => {
    const { sales, highestSeq } = ensureUniqueSequentialSalesNumbers(
      [
        {
          id: "q1",
          receiptNo: "QUEUED-AB12",
          createdAt: "2026-12-10T01:00:00Z",
          queuedOffline: true,
        },
        {
          id: "s1",
          receiptNo: "SI-000001",
          createdAt: "2026-12-10T02:00:00Z",
        },
      ],
      { prefix: "SI-", countryCode: "PH" },
    );

    expect(sales.find((s) => s.id === "q1")?.receiptNo).toBe("QUEUED-AB12");
    expect(sales.find((s) => s.id === "s1")?.receiptNo).toBe("SI-000001");
    expect(highestSeq).toBe(1);
  });
});
