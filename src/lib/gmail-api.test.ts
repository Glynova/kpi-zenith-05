import { describe, expect, it, vi } from "vitest";

import {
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
  it("contains all 14 approved Gmail scopes", () => {
    expect(GMAIL_OAUTH_SCOPES).toHaveLength(14);
    expect(GMAIL_OAUTH_SCOPES).toContain("https://mail.google.com/");
    expect(GMAIL_OAUTH_SCOPES).toContain("https://www.googleapis.com/auth/gmail.send");
    expect(GMAIL_OAUTH_SCOPES).toContain("https://www.googleapis.com/auth/gmail.compose");
    expect(GMAIL_OAUTH_SCOPES).toContain("https://www.googleapis.com/auth/gmail.readonly");
    expect(GMAIL_OAUTH_SCOPES).toContain("https://www.googleapis.com/auth/gmail.modify");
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
});
