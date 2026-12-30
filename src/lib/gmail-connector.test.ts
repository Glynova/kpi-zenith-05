/* eslint-disable @typescript-eslint/no-explicit-any */
import { afterEach, describe, expect, it, vi } from "vitest";

import { startLovableGmailConnect } from "./gmail-broker";
import {
  createPoGmailDraftOnServer,
  GMAIL_API_BASE,
  GMAIL_GATEWAY_BASE,
  saveUserGmailBrokerConnection,
} from "./gmail-connector.server";

function createFakeAdmin(initial?: {
  connection?: Record<string, any> | null;
  po?: Record<string, any> | null;
  supplier?: Record<string, any> | null;
  items?: any[];
  businessName?: string;
}) {
  let storedConnection = initial?.connection ? { ...initial.connection } : null;

  return {
    getStoredConnection: () => storedConnection,
    from(table: string) {
      if (table === "user_gmail_connections") {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          async maybeSingle() {
            return { data: storedConnection, error: null };
          },
          async upsert(row: Record<string, any>) {
            storedConnection = { ...(storedConnection ?? {}), ...row };
            return { error: null };
          },
          update(patch: Record<string, any>) {
            storedConnection = storedConnection ? { ...storedConnection, ...patch } : patch;
            return {
              eq: async () => ({ error: null }),
            };
          },
          delete() {
            storedConnection = null;
            return { eq: async () => ({ error: null }) };
          },
        };
      }
      if (table === "purchase_orders") {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          async maybeSingle() {
            return { data: initial?.po ?? null, error: null };
          },
        };
      }
      if (table === "suppliers") {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          async maybeSingle() {
            return { data: initial?.supplier ?? null, error: null };
          },
        };
      }
      if (table === "purchase_order_items") {
        return {
          select() {
            return this;
          },
          async eq() {
            return { data: initial?.items ?? [], error: null };
          },
        };
      }
      if (table === "businesses") {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          async maybeSingle() {
            return { data: { name: initial?.businessName ?? "Daraven Cafe" }, error: null };
          },
        };
      }
      if (table === "business_settings") {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          async maybeSingle() {
            return { data: { currency: "PHP" }, error: null };
          },
        };
      }
      return {};
    },
  };
}

const fakeSupabaseMember = {
  rpc: async () => ({ data: "manager", error: null }),
};

const basePo = {
  id: "po-1",
  business_id: "biz-1",
  po_number: "PO-0099",
  status: "approved",
  order_date: "2026-12-14",
  expected_date: "2026-12-18",
  approved_at: "2026-12-14T08:00:00Z",
  sent_at: null,
  notes: "Deliver before noon",
  total: 1200,
  supplier_id: "sup-1",
};

const baseItems = [
  {
    quantity: 4,
    entered_quantity: 4,
    unit: "kg",
    entered_unit: "kg",
    unit_cost: 300,
    product_id: "prod-1",
    products: { name: "Single Origin Beans" },
  },
];

describe("Lovable-brokered Gmail connector", () => {
  const envBackup = { ...process.env };

  afterEach(() => {
    process.env = { ...envBackup };
  });

  it("handles unconfigured preview, redirected OAuth, and inline grant sync in client broker", async () => {
    const unconfigured = await startLovableGmailConnect("po-1", {
      isConfigured: () => false,
    });
    expect(unconfigured.status).toBe("unconfigured");

    const capturedOpts: any[] = [];
    const redirected = await startLovableGmailConnect("po-1", {
      isConfigured: () => true,
      origin: "https://app.daraven.test",
      signInWithOAuth: async (_provider, opts) => {
        capturedOpts.push(opts);
        return { redirected: true, error: null };
      },
    });
    expect(redirected.status).toBe("redirected");
    expect(capturedOpts[0].redirect_uri).toBe(
      "https://app.daraven.test/auth/callback?gmail_connect=1&po=po-1",
    );
    expect(capturedOpts[0].extraParams.scopes).toContain("gmail.compose");

    const connected = await startLovableGmailConnect("po-1", {
      isConfigured: () => true,
      origin: "https://app.daraven.test",
      signInWithOAuth: async () => ({
        tokens: { access_token: "sb-a", refresh_token: "sb-r" },
        error: null,
      }),
      syncGrant: async () => ({
        status: "connected",
        statusInfo: {
          configured: true,
          connected: true,
          email: "buyer@daraven.ph",
          mode: "lovable_oauth",
          scope: "https://www.googleapis.com/auth/gmail.compose",
          gatewayConfigured: false,
        },
      }),
    });
    expect(connected.status).toBe("connected");
    if (connected.status === "connected") {
      expect(connected.statusInfo.email).toBe("buyer@daraven.ph");
    }
  });

  it("blocks unapproved POs and missing supplier emails before calling Gmail API", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";

    const unapprovedAdmin = createFakeAdmin({
      po: { ...basePo, status: "pending_approval" },
      supplier: { id: "sup-1", name: "Acme", email: "orders@acme.ph" },
      items: baseItems,
    });
    const unapprovedRes = await createPoGmailDraftOnServer(unapprovedAdmin, fakeSupabaseMember, {
      userId: "user-1",
      businessId: "biz-1",
      poId: "po-1",
    });
    expect(unapprovedRes).toMatchObject({ ok: false, code: "not_approved" });

    const missingEmailAdmin = createFakeAdmin({
      po: basePo,
      supplier: { id: "sup-1", name: "Acme", email: "" },
      items: baseItems,
    });
    const missingEmailRes = await createPoGmailDraftOnServer(
      missingEmailAdmin,
      fakeSupabaseMember,
      {
        userId: "user-1",
        businessId: "biz-1",
        poId: "po-1",
      },
    );
    expect(missingEmailRes).toMatchObject({ ok: false, code: "missing_supplier_email" });
  });

  it("creates a Gmail draft with user OAuth token and refreshes automatically on 401", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    process.env.GOOGLE_CLIENT_ID = "google-client-id";
    process.env.GOOGLE_CLIENT_SECRET = "google-client-secret";

    const admin = createFakeAdmin({
      po: basePo,
      supplier: { id: "sup-1", name: "Acme Roasters", email: "orders@acme.ph" },
      items: baseItems,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === `${GMAIL_API_BASE}/gmail/v1/users/me/profile`) {
        return new Response(JSON.stringify({ emailAddress: "buyer@daraven.ph" }), { status: 200 });
      }
      if (url === `${GMAIL_API_BASE}/gmail/v1/users/me/drafts`) {
        const auth = (init?.headers as Record<string, string>)?.Authorization;
        if (auth === "Bearer expired-token") {
          return new Response("unauthorized", { status: 401 });
        }
        expect(auth).toBe("Bearer fresh-token");
        const body = JSON.parse(String(init?.body ?? "{}"));
        expect(typeof body.message?.raw).toBe("string");
        return new Response(JSON.stringify({ id: "r-draft-1", message: { id: "m-123" } }), {
          status: 200,
        });
      }
      if (url === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({ access_token: "fresh-token", expires_in: 3600 }), {
          status: 200,
        });
      }
      return new Response("not found", { status: 404 });
    });

    const status = await saveUserGmailBrokerConnection(
      admin,
      {
        userId: "user-1",
        providerToken: "expired-token",
        providerRefreshToken: "refresh-token-1",
        googleEmail: "fallback@daraven.ph",
      },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );

    expect(status.connected).toBe(true);
    expect(status.email).toBe("buyer@daraven.ph");

    const draftResult = await createPoGmailDraftOnServer(
      admin,
      fakeSupabaseMember,
      { userId: "user-1", businessId: "biz-1", poId: "po-1" },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );

    expect(draftResult).toEqual({
      ok: true,
      draftId: "r-draft-1",
      messageId: "m-123",
      gmailDraftUrl: "https://mail.google.com/mail/u/0/#drafts?compose=m-123",
      connectedEmail: "buyer@daraven.ph",
    });
  });

  it("supports Lovable Connector Gateway per-user draft creation when LOVABLE_API_KEY and GMAIL_API_KEY are set", async () => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    process.env.LOVABLE_API_KEY = "lovable-key-123";
    process.env.GMAIL_API_KEY = "gmail-conn-key-456";

    const admin = createFakeAdmin({
      po: basePo,
      supplier: { id: "sup-1", name: "Acme Roasters", email: "orders@acme.ph" },
      items: baseItems,
    });

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      if (url === `${GMAIL_GATEWAY_BASE}/gmail/v1/users/me/profile`) {
        expect(headers.Authorization).toBe("Bearer lovable-key-123");
        expect(headers["X-Connection-Api-Key"]).toBe("gmail-conn-key-456");
        expect(headers["X-App-User-Id"]).toBe("user-42");
        return new Response(JSON.stringify({ emailAddress: "staff@daraven.ph" }), { status: 200 });
      }
      if (url === `${GMAIL_GATEWAY_BASE}/gmail/v1/users/me/drafts`) {
        expect(headers["X-App-User-Id"]).toBe("user-42");
        return new Response(JSON.stringify({ id: "gw-draft-9", message: { id: "gw-msg-9" } }), {
          status: 200,
        });
      }
      return new Response("not found", { status: 404 });
    });

    const status = await saveUserGmailBrokerConnection(
      admin,
      {
        userId: "user-42",
        useGatewayProbe: true,
      },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(status.connected).toBe(true);
    expect(status.mode).toBe("lovable_gateway");
    expect(status.email).toBe("staff@daraven.ph");

    const draftResult = await createPoGmailDraftOnServer(
      admin,
      fakeSupabaseMember,
      { userId: "user-42", businessId: "biz-1", poId: "po-1" },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(draftResult).toMatchObject({
      ok: true,
      draftId: "gw-draft-9",
      messageId: "gw-msg-9",
      connectedEmail: "staff@daraven.ph",
    });
  });
});
