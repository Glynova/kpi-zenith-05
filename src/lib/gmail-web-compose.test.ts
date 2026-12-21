import { describe, expect, it } from "vitest";

import { buildFormattedEmailHtml, buildStatementGmailPayload } from "./gmail-document-payloads";
import {
  buildGmailWebComposeUrl,
  DEFAULT_GMAIL_WEB_BODY_LIMIT,
  DEFAULT_GMAIL_WEB_TRUNCATION_NOTE,
} from "./gmail-web-compose";

describe("buildGmailWebComposeUrl", () => {
  it("always sets view=cm and fs=1 and omits blank optional fields", () => {
    const url = new URL(
      buildGmailWebComposeUrl({
        to: "   ",
        subject: "",
        cc: "  ",
        bcc: undefined,
        body: "",
      }),
    );

    expect(url.origin + url.pathname).toBe("https://mail.google.com/mail/");
    expect(url.searchParams.get("view")).toBe("cm");
    expect(url.searchParams.get("fs")).toBe("1");
    expect(url.searchParams.has("to")).toBe(false);
    expect(url.searchParams.has("su")).toBe(false);
    expect(url.searchParams.has("cc")).toBe(false);
    expect(url.searchParams.has("bcc")).toBe(false);
    expect(url.searchParams.has("body")).toBe(false);
  });

  it("trims recipient/subject fields and safely encodes reserved characters and newlines", () => {
    const url = new URL(
      buildGmailWebComposeUrl({
        to: "  client@example.com  ",
        cc: " copy@example.com ",
        bcc: " audit@example.com ",
        subject: "  Invoice #INV-2026-001 & Quote?  ",
        body: "Hi John,\n\nTotal: ₱1,250.00 (Tax #1 & Fee?)\n\nThanks!",
      }),
    );

    expect(url.searchParams.get("to")).toBe("client@example.com");
    expect(url.searchParams.get("cc")).toBe("copy@example.com");
    expect(url.searchParams.get("bcc")).toBe("audit@example.com");
    expect(url.searchParams.get("su")).toBe("Invoice #INV-2026-001 & Quote?");
    expect(url.searchParams.get("body")).toBe(
      "Hi John,\n\nTotal: ₱1,250.00 (Tax #1 & Fee?)\n\nThanks!",
    );
  });

  it("does not truncate bodies at or under the 1800-character limit", () => {
    const exactBody = "A".repeat(DEFAULT_GMAIL_WEB_BODY_LIMIT);
    const url = new URL(buildGmailWebComposeUrl({ body: exactBody }));
    expect(url.searchParams.get("body")).toBe(exactBody);
  });

  it("truncates long bodies over 1800 characters with the default note", () => {
    const longBody = `${"Line item detail\n".repeat(140)}trailing`;
    expect(longBody.length).toBeGreaterThan(DEFAULT_GMAIL_WEB_BODY_LIMIT);

    const url = new URL(buildGmailWebComposeUrl({ body: longBody }));
    const decoded = url.searchParams.get("body") ?? "";

    expect(decoded.endsWith(`\n\n${DEFAULT_GMAIL_WEB_TRUNCATION_NOTE}`)).toBe(true);
    expect(decoded.startsWith(longBody.slice(0, 100))).toBe(true);
  });

  it("supports custom maxBodyLength and truncationNote", () => {
    const url = new URL(
      buildGmailWebComposeUrl({
        body: "Hello world from Daraven ERP!",
        maxBodyLength: 11,
        truncationNote: "... (Shortened)",
      }),
    );

    expect(url.searchParams.get("body")).toBe("Hello world\n\n... (Shortened)");
  });
});

describe("buildStatementGmailPayload", () => {
  it("formats overdue balance and unpaid/paid entries", () => {
    const payload = buildStatementGmailPayload({
      customerName: "Maria Santos",
      customerEmail: "  maria@example.com ",
      balanceOwed: 1500,
      daysOverdue: 7,
      businessName: "Kape Central",
      currencyCode: "PHP",
      entries: [
        {
          title: "INV-101 · Espresso Beans",
          dateLabel: "2026-12-01 · Late",
          amount: 1500,
          unpaid: true,
        },
        {
          title: "RCP-099 · Croissant",
          dateLabel: "2026-12-02 · Paid Cash",
          amount: 250,
          unpaid: false,
        },
      ],
    });

    expect(payload.to).toBe("maria@example.com");
    expect(payload.subject).toBe("Statement for Maria Santos — Kape Central");
    expect(payload.bodyHtml).toContain("Account Statement");
    expect(payload.bodyHtml).toContain("INV-101 · Espresso Beans");
    expect(payload.bodyHtml).toContain("7 days overdue");
    expect(payload.bodyText).toContain("7 days overdue");
    expect(payload.bodyText).toContain("INV-101 · Espresso Beans");
    expect(payload.bodyText).toContain("[Unpaid]");
    expect(payload.bodyText).toContain("RCP-099 · Croissant");
  });

  it("handles settled customers with no recorded transactions", () => {
    const payload = buildStatementGmailPayload({
      customerName: "Juan Dela Cruz",
      customerEmail: null,
      balanceOwed: 0,
      businessName: "  ",
      currencyCode: "PHP",
      entries: [],
    });

    expect(payload.to).toBe("");
    expect(payload.subject).toBe("Statement for Juan Dela Cruz — Our Shop");
    expect(payload.bodyText).toContain("(Paid up)");
    expect(payload.bodyText).toContain("Status: Settled");
    expect(payload.bodyText).toContain("No transactions recorded yet.");
  });

  it("escapes untrusted HTML in buildFormattedEmailHtml", () => {
    const html = buildFormattedEmailHtml({
      subject: "Hello <script>alert(1)</script>",
      bodyText: "Line 1\nLine 2\n\n<b>Second paragraph</b>",
      senderName: "Shop & Co",
    });
    expect(html).toContain("Shop &amp; Co");
    expect(html).toContain("Hello &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Line 1<br>Line 2");
    expect(html).toContain("&lt;b&gt;Second paragraph&lt;/b&gt;");
  });
});
