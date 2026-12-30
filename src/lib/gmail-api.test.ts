import { describe, expect, it, vi } from "vitest";

import {
  buildEmlDraftDocument,
  buildEmlDraftFilename,
  buildGmailDraftMimeMessage,
  buildGmailMimeMessage,
  decodeBase64UrlUtf8,
  fetchGmailProfile,
  GmailApiError,
  isGmailReconnectError,
  parseGmailMessageResource,
  parseRecipientList,
} from "@/lib/gmail-api";
import { buildInvoiceGmailPayload } from "@/lib/gmail-document-payloads";
import { encodeBase64UrlUtf8 } from "@/lib/po-workflow";
import { GMAIL_OAUTH_SCOPES } from "@/lib/gmail-oauth";

describe("Gmail OAuth scopes", () => {
  it("requests only the gmail.compose scope", () => {
    expect(GMAIL_OAUTH_SCOPES).toEqual(["https://www.googleapis.com/auth/gmail.compose"]);
  });
});

describe("parseRecipientList", () => {
  it("parses comma/semicolon lists, display names, and deduplicates case-insensitively", () => {
    const parsed = parseRecipientList(
      "Alice <alice@example.com>, bob@example.com; ALICE@example.com",
    );
    expect(parsed.emails).toEqual(["alice@example.com", "bob@example.com"]);
    expect(parsed.invalid).toEqual([]);
  });

  it("flags invalid addresses", () => {
    const parsed = parseRecipientList("good@example.com, not-an-email");
    expect(parsed.emails).toEqual(["good@example.com"]);
    expect(parsed.invalid).toEqual(["not-an-email"]);
  });
});

describe("MIME builders & UTF-8 base64url", () => {
  it("round-trips UTF-8 text including peso sign and accented characters", () => {
    const source = "Total: ₱1,250.50 — Café Niño";
    expect(decodeBase64UrlUtf8(encodeBase64UrlUtf8(source))).toBe(source);
  });

  it("strips CRLF injection attempts from headers and encodes UTF-8 subjects", () => {
    const mime = buildGmailMimeMessage({
      from: "owner@shop.com\r\nBcc: evil@attacker.com",
      to: "buyer@example.com",
      subject: "Receipt ₱500\r\nX-Injected: true",
      bodyText: "Thank you for your purchase!",
    });
    expect(mime).not.toContain("\r\nBcc: evil@attacker.com");
    expect(mime).not.toContain("\r\nX-Injected: true");
    expect(mime).toContain("Subject: =?UTF-8?B?");
    expect(mime).toContain('Content-Type: text/plain; charset="UTF-8"');
  });

  it("creates multipart/alternative MIME when HTML body is provided", () => {
    const mime = buildGmailMimeMessage({
      from: "owner@shop.com",
      to: "buyer@example.com",
      cc: "acct@shop.com",
      subject: "Invoice #INV-101",
      bodyText: "Plain text invoice",
      bodyHtml: "<h1>Invoice #INV-101</h1>",
    });
    expect(mime).toContain("Cc: acct@shop.com");
    expect(mime).toContain("multipart/alternative");
    expect(mime).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(mime).toContain('Content-Type: text/html; charset="UTF-8"');
  });

  it("allows saving a draft without a recipient yet", () => {
    const mime = buildGmailDraftMimeMessage({
      from: "owner@shop.com",
      to: "",
      subject: "Work in progress",
      bodyText: "Draft body",
    });
    expect(mime).not.toContain("\r\nTo: ");
    expect(mime).toContain("Subject: Work in progress");
  });

  it("rejects invalid recipient in send MIME", () => {
    expect(() =>
      buildGmailMimeMessage({
        to: "invalid-address",
        subject: "Test",
        bodyText: "Body",
      }),
    ).toThrowError(GmailApiError);
  });
});

describe(".eml draft builder & filename sanitizer", () => {
  it("prepends X-Unsent: 1 and RFC 2822 Date header while preserving HTML and text parts", () => {
    const fixedDate = new Date("2026-12-21T15:30:00.000Z");
    const eml = buildEmlDraftDocument(
      {
        to: "employee@example.com",
        subject: "Payslip Dec 2026\r\nBcc: evil@attacker.com",
        bodyText: "Plain text payslip ₱15,000",
        bodyHtml: "<h1>Payslip ₱15,000</h1>",
      },
      fixedDate,
    );
    expect(eml.startsWith("X-Unsent: 1\r\n")).toBe(true);
    expect(eml).toContain(`Date: ${fixedDate.toUTCString()}\r\n`);
    expect(eml).toContain("To: employee@example.com");
    expect(eml).not.toContain("\r\nBcc: evil@attacker.com");
    expect(eml).toContain("multipart/alternative");
    expect(eml).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(eml).toContain('Content-Type: text/html; charset="UTF-8"');
  });

  it("allows creating an .eml draft without a recipient yet", () => {
    const eml = buildEmlDraftDocument({
      to: "",
      subject: "Draft Invoice",
      bodyText: "Hello",
      bodyHtml: "<p>Hello</p>",
    });
    expect(eml).toContain("X-Unsent: 1\r\n");
    expect(eml).not.toContain("\r\nTo: ");
    expect(eml).toContain("Subject: Draft Invoice");
  });

  it("sanitizes .eml filenames safely", () => {
    expect(buildEmlDraftFilename("PAY-2026/12:01 *Draft*")).toBe("PAY-2026-12-01-Draft.eml");
    expect(buildEmlDraftFilename("Café Niño Receipt")).toBe("Cafe-Nino-Receipt.eml");
    expect(buildEmlDraftFilename("", "Invoice #INV-101")).toBe("Invoice-INV-101.eml");
    expect(buildEmlDraftFilename("CON")).toBe("email-draft.eml");
    expect(buildEmlDraftFilename("///", "")).toBe("email-draft.eml");
    expect(buildEmlDraftFilename("already-named.eml")).toBe("already-named.eml");
  });
});

describe("Gmail API response parsing & error mapping", () => {
  it("extracts headers and nested multipart text/html bodies", () => {
    const parsed = parseGmailMessageResource({
      id: "msg-1",
      threadId: "thr-1",
      snippet: "Snippet preview",
      internalDate: "1700000000000",
      payload: {
        mimeType: "multipart/alternative",
        headers: [
          { name: "From", value: "me@example.com" },
          { name: "To", value: "client@example.com" },
          { name: "Subject", value: "Your receipt" },
        ],
        parts: [
          {
            mimeType: "text/plain",
            body: { data: encodeBase64UrlUtf8("Hello ₱100") },
          },
          {
            mimeType: "text/html",
            body: { data: encodeBase64UrlUtf8("<p>Hello ₱100</p>") },
          },
        ],
      },
    });
    expect(parsed.to).toBe("client@example.com");
    expect(parsed.subject).toBe("Your receipt");
    expect(parsed.bodyText).toBe("Hello ₱100");
    expect(parsed.bodyHtml).toBe("<p>Hello ₱100</p>");
  });

  it("flags 401 responses as reconnect-required errors", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Invalid Credentials" } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(fetchGmailProfile("expired-token", mockFetch)).rejects.toSatisfy((err: unknown) =>
      isGmailReconnectError(err),
    );
  });
});

describe("buildInvoiceGmailPayload", () => {
  it("escapes HTML and includes totals and document metadata", () => {
    const payload = buildInvoiceGmailPayload({
      invoice: {
        id: "inv-1",
        invoiceNumber: "INV-2026-001",
        customerId: "cust-1",
        customerName: 'ACME <Corp> & "Co"',
        issuedDate: "2026-12-01",
        dueDate: "2026-12-15",
        amount: 2500,
        paid: 500,
        status: "Unpaid",
        items: [{ name: "Widget", qty: 2, price: 1250, unit: "pcs" }],
      },
      customerEmail: "billing@acme.test",
      businessName: "Daraven Store",
      currencyCode: "PHP",
    });
    expect(payload.to).toBe("billing@acme.test");
    expect(payload.subject).toContain("INV-2026-001");
    expect(payload.bodyText).toContain("Balance due");
    expect(payload.bodyHtml).toContain("ACME &lt;Corp&gt; &amp; &quot;Co&quot;");
  });

  it("includes escaped customer TIN, address, phone, and email when provided", () => {
    const payload = buildInvoiceGmailPayload({
      invoice: {
        id: "inv-2",
        invoiceNumber: "INV-2026-002",
        customerId: "cust-2",
        customerName: "Beta Corp",
        customerTin: "123-456-789-000",
        issuedDate: "2026-12-21",
        dueDate: "2026-12-30",
        amount: 1000,
        paid: 0,
        status: "Unpaid",
        items: [{ name: "Service", qty: 1, price: 1000 }],
      },
      customerEmail: "ap@beta.test",
      customerAddress: "123 Main St <Tower A>",
      customerPhone: "+63 917 000 1111",
      businessName: "Daraven Store",
      currencyCode: "PHP",
    });

    expect(payload.bodyText).toContain("Customer TIN: 123-456-789-000");
    expect(payload.bodyText).toContain("Address: 123 Main St <Tower A>");
    expect(payload.bodyText).toContain("Phone: +63 917 000 1111");
    expect(payload.bodyText).toContain("Email: ap@beta.test");

    expect(payload.bodyHtml).toContain("123-456-789-000");
    expect(payload.bodyHtml).toContain("123 Main St &lt;Tower A&gt;");
    expect(payload.bodyHtml).toContain("+63 917 000 1111");
    expect(payload.bodyHtml).toContain("ap@beta.test");
  });
});
