/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Server-only Lovable-brokered Gmail connector & PO draft creation service.
 * Never imported at top-level by client modules — load dynamically inside server handlers.
 */

import { readServerEnv } from "@/lib/env";
import { formatCurrency } from "@/lib/format";
import {
  buildGmailDraftOpenUrl,
  buildPurchaseOrderEmailPayload,
  buildRfc2822MimeMessage,
  encodeBase64UrlUtf8,
  isPoOutreachUnlocked,
  isValidSupplierEmail,
  type PurchaseOrderPrintable,
} from "@/lib/po-workflow";

export const GMAIL_GATEWAY_BASE = "https://connector-gateway.lovable.dev/gmail";
export const GMAIL_API_BASE = "https://gmail.googleapis.com";
export const GMAIL_COMPOSE_SCOPE = "https://www.googleapis.com/auth/gmail.compose";

export type GmailConnectorMode = "lovable_oauth" | "lovable_gateway" | "unconfigured";

export type GmailConnectorStatus = {
  configured: boolean;
  connected: boolean;
  email: string | null;
  mode: GmailConnectorMode;
  scope: string | null;
  gatewayConfigured: boolean;
  reason?: string;
};

export type CreatePoGmailDraftResult =
  | {
      ok: true;
      draftId: string;
      messageId: string | null;
      gmailDraftUrl: string;
      connectedEmail: string | null;
    }
  | {
      ok: false;
      code:
        | "unconfigured"
        | "not_connected"
        | "reconnect_required"
        | "missing_supplier_email"
        | "not_approved"
        | "not_found"
        | "forbidden"
        | "provider_error";
      message: string;
    };

export type GmailConnectionRow = {
  user_id: string;
  google_email: string | null;
  provider_access_token: string | null;
  provider_refresh_token: string | null;
  token_expires_at: string | null;
  scope: string | null;
  broker_source: string | null;
};

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "PGRST205" ||
    err.code === "42P01" ||
    /user_gmail_connections/i.test(String(err.message ?? ""))
  );
}

function getGatewayConfig(): { lovableApiKey: string | null; gmailApiKey: string | null } {
  return {
    lovableApiKey: readServerEnv("LOVABLE_API_KEY"),
    gmailApiKey: readServerEnv("GMAIL_API_KEY"),
  };
}

function getGoogleOAuthRefreshConfig(): { clientId: string | null; clientSecret: string | null } {
  return {
    clientId: readServerEnv("GOOGLE_CLIENT_ID"),
    clientSecret: readServerEnv("GOOGLE_CLIENT_SECRET"),
  };
}

async function readUserConnectionRow(
  admin: any,
  userId: string,
): Promise<{ row: GmailConnectionRow | null; tableMissing: boolean }> {
  const { data, error } = await admin
    .from("user_gmail_connections")
    .select(
      "user_id, google_email, provider_access_token, provider_refresh_token, token_expires_at, scope, broker_source",
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return { row: null, tableMissing: true };
    }
    throw new Error(error.message || "Could not inspect Gmail connection.");
  }

  return { row: (data as GmailConnectionRow | null) ?? null, tableMissing: false };
}

export async function getUserGmailConnectorStatus(
  admin: any,
  userId: string,
): Promise<GmailConnectorStatus> {
  const { lovableApiKey, gmailApiKey } = getGatewayConfig();
  const gatewayConfigured = Boolean(lovableApiKey && gmailApiKey);
  const supabaseConfigured = Boolean(
    readServerEnv("SUPABASE_URL") && readServerEnv("SUPABASE_SERVICE_ROLE_KEY"),
  );

  if (!supabaseConfigured) {
    return {
      configured: gatewayConfigured,
      connected: false,
      email: null,
      mode: gatewayConfigured ? "lovable_gateway" : "unconfigured",
      scope: null,
      gatewayConfigured,
      reason: "Server environment is running in local preview mode.",
    };
  }

  const { row, tableMissing } = await readUserConnectionRow(admin, userId);
  if (tableMissing) {
    return {
      configured: gatewayConfigured,
      connected: false,
      email: null,
      mode: gatewayConfigured ? "lovable_gateway" : "unconfigured",
      scope: null,
      gatewayConfigured,
      reason: "Gmail connection storage migration has not been applied yet.",
    };
  }

  const hasOAuthToken = Boolean(row?.provider_access_token || row?.provider_refresh_token);
  const hasGatewayLink = Boolean(
    gatewayConfigured && row?.broker_source === "lovable_gateway" && row?.google_email,
  );
  const connected = hasOAuthToken || hasGatewayLink;

  const mode: GmailConnectorMode = hasOAuthToken
    ? "lovable_oauth"
    : gatewayConfigured
      ? "lovable_gateway"
      : row || supabaseConfigured
        ? "lovable_oauth"
        : "unconfigured";

  return {
    configured: Boolean(supabaseConfigured || gatewayConfigured),
    connected,
    email: connected ? (row?.google_email ?? null) : null,
    mode,
    scope: row?.scope ?? null,
    gatewayConfigured,
  };
}

async function fetchGmailProfileEmail(
  urlBase: string,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  try {
    const res = await fetchImpl(`${urlBase}/gmail/v1/users/me/profile`, {
      method: "GET",
      headers,
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { emailAddress?: string } | null;
    return typeof json?.emailAddress === "string" && isValidSupplierEmail(json.emailAddress)
      ? json.emailAddress.trim()
      : null;
  } catch {
    return null;
  }
}

export async function saveUserGmailBrokerConnection(
  admin: any,
  input: {
    userId: string;
    providerToken?: string | null;
    providerRefreshToken?: string | null;
    googleEmail?: string | null;
    scope?: string | null;
    useGatewayProbe?: boolean;
  },
  deps: { fetchImpl?: typeof fetch } = {},
): Promise<GmailConnectorStatus> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const { lovableApiKey, gmailApiKey } = getGatewayConfig();
  const gatewayConfigured = Boolean(lovableApiKey && gmailApiKey);
  const cleanToken = input.providerToken?.trim() || null;
  const cleanRefresh = input.providerRefreshToken?.trim() || null;

  let resolvedEmail =
    input.googleEmail && isValidSupplierEmail(input.googleEmail) ? input.googleEmail.trim() : null;
  let brokerSource = "lovable_broker";

  if (cleanToken) {
    const profileEmail = await fetchGmailProfileEmail(
      GMAIL_API_BASE,
      { Authorization: `Bearer ${cleanToken}` },
      fetchImpl,
    );
    if (profileEmail) resolvedEmail = profileEmail;
  } else if (input.useGatewayProbe && gatewayConfigured) {
    const profileEmail = await fetchGmailProfileEmail(
      GMAIL_GATEWAY_BASE,
      {
        Authorization: `Bearer ${lovableApiKey}`,
        "X-Connection-Api-Key": gmailApiKey!,
        "X-App-User-Id": input.userId,
      },
      fetchImpl,
    );
    if (!profileEmail) {
      return {
        configured: true,
        connected: false,
        email: null,
        mode: "lovable_gateway",
        scope: null,
        gatewayConfigured,
        reason:
          "Lovable Gmail gateway did not return an authorized user mailbox yet. Connect via Lovable or continue in Gmail web compose.",
      };
    }
    resolvedEmail = profileEmail;
    brokerSource = "lovable_gateway";
  } else {
    return {
      configured: true,
      connected: false,
      email: null,
      mode: gatewayConfigured ? "lovable_gateway" : "lovable_oauth",
      scope: null,
      gatewayConfigured,
      reason:
        "Google sign-in completed, but Gmail compose authorization was not granted yet. Enable Gmail scope in Lovable or use Gmail web compose.",
    };
  }

  const nowIso = new Date().toISOString();
  // Google access tokens expire in ~3600s when issued via OAuth implicit/code grants.
  const expiresIso = cleanToken ? new Date(Date.now() + 50 * 60 * 1000).toISOString() : null;

  const { error } = await admin.from("user_gmail_connections").upsert(
    {
      user_id: input.userId,
      google_email: resolvedEmail,
      provider_access_token: cleanToken,
      ...(cleanRefresh ? { provider_refresh_token: cleanRefresh } : {}),
      token_expires_at: expiresIso,
      scope: input.scope?.trim() || GMAIL_COMPOSE_SCOPE,
      broker_source: brokerSource,
      connected_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "user_id" },
  );

  if (error) {
    if (isMissingTableError(error)) {
      return {
        configured: false,
        connected: false,
        email: null,
        mode: "unconfigured",
        scope: null,
        gatewayConfigured,
        reason: "Gmail connection storage migration has not been applied yet.",
      };
    }
    throw new Error(error.message || "Could not save Gmail connection.");
  }

  return getUserGmailConnectorStatus(admin, input.userId);
}

export async function disconnectUserGmailConnection(
  admin: any,
  userId: string,
): Promise<{ ok: true }> {
  const { error } = await admin.from("user_gmail_connections").delete().eq("user_id", userId);
  if (error && !isMissingTableError(error)) {
    throw new Error(error.message || "Could not disconnect Gmail account.");
  }
  return { ok: true };
}

async function refreshGoogleAccessToken(
  admin: any,
  userId: string,
  refreshToken: string,
  fetchImpl: typeof fetch,
): Promise<string | null> {
  const { clientId, clientSecret } = getGoogleOAuthRefreshConfig();
  if (!clientId || !clientSecret) return null;

  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });

  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
  } | null;
  if (!data?.access_token) return null;

  const ttlMs = Math.max(300, Number(data.expires_in ?? 3600) - 120) * 1000;
  await admin
    .from("user_gmail_connections")
    .update({
      provider_access_token: data.access_token,
      token_expires_at: new Date(Date.now() + ttlMs).toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);

  return data.access_token;
}

export async function createPoGmailDraftOnServer(
  admin: any,
  supabase: any,
  input: {
    userId: string;
    businessId: string;
    poId: string;
  },
  deps: { fetchImpl?: typeof fetch } = {},
): Promise<CreatePoGmailDraftResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;

  const { data: role, error: roleError } = await supabase.rpc("business_role", {
    _business_id: input.businessId,
  });
  if (roleError || !role) {
    return { ok: false, code: "forbidden", message: "You do not have access to this business." };
  }

  const { data: poRow, error: poErr } = await admin
    .from("purchase_orders")
    .select(
      "id, business_id, po_number, status, order_date, expected_date, approved_at, sent_at, notes, total, supplier_id",
    )
    .eq("id", input.poId)
    .eq("business_id", input.businessId)
    .maybeSingle();

  if (poErr) {
    return {
      ok: false,
      code: "provider_error",
      message: poErr.message || "Could not load purchase order.",
    };
  }
  if (!poRow) {
    return { ok: false, code: "not_found", message: "Purchase order not found." };
  }
  if (!isPoOutreachUnlocked(poRow.status)) {
    return {
      ok: false,
      code: "not_approved",
      message: "Manager approval is required before composing an email for this purchase order.",
    };
  }

  const [{ data: supplierRow }, { data: lineRows }, { data: bizRow }, { data: settingsRow }] =
    await Promise.all([
      admin
        .from("suppliers")
        .select("id, name, contact_person, phone, email, address")
        .eq("id", poRow.supplier_id)
        .eq("business_id", input.businessId)
        .maybeSingle(),
      admin
        .from("purchase_order_items")
        .select(
          "quantity, entered_quantity, unit, entered_unit, unit_cost, product_id, products(name)",
        )
        .eq("purchase_order_id", poRow.id),
      admin.from("businesses").select("name").eq("id", input.businessId).maybeSingle(),
      admin
        .from("business_settings")
        .select("currency")
        .eq("business_id", input.businessId)
        .maybeSingle(),
    ]);

  const supplierEmail = String(supplierRow?.email ?? "").trim();
  if (!isValidSupplierEmail(supplierEmail)) {
    return {
      ok: false,
      code: "missing_supplier_email",
      message: "Save a valid email address for this supplier before composing in Gmail.",
    };
  }

  const businessName = String(bizRow?.name ?? "Shop").trim() || "Shop";
  const currencyCode = String(settingsRow?.currency ?? "PHP").trim() || "PHP";

  const printable: PurchaseOrderPrintable = {
    poNumber: String(poRow.po_number || poRow.id),
    status: String(poRow.status || "approved"),
    date: poRow.order_date
      ? String(poRow.order_date).slice(0, 10)
      : formatCurrency(0, currencyCode),
    expectedDate: poRow.expected_date ? String(poRow.expected_date).slice(0, 10) : null,
    approvedAt: poRow.approved_at ? String(poRow.approved_at) : null,
    sentAt: poRow.sent_at ? String(poRow.sent_at) : null,
    notes: poRow.notes ? String(poRow.notes) : null,
    supplierName: String(supplierRow?.name ?? "Supplier"),
    supplierContact: supplierRow?.contact_person ? String(supplierRow.contact_person) : undefined,
    supplierPhone: supplierRow?.phone ? String(supplierRow.phone) : undefined,
    supplierEmail,
    supplierAddress: supplierRow?.address ? String(supplierRow.address) : undefined,
    total: Number(poRow.total ?? 0),
    items: (Array.isArray(lineRows) ? lineRows : []).map((ln: any) => ({
      name: String(ln?.products?.name ?? "Item"),
      ordered: Number(ln?.entered_quantity ?? ln?.quantity ?? 0),
      unit: String(ln?.entered_unit || ln?.unit || "pcs"),
      unitCost: Number(ln?.unit_cost ?? 0),
    })),
  };

  // Fix date display if order_date was missing
  if (!poRow.order_date) {
    printable.date = new Date().toISOString().slice(0, 10);
  }

  const { row, tableMissing } = await readUserConnectionRow(admin, input.userId);
  const { lovableApiKey, gmailApiKey } = getGatewayConfig();
  const gatewayConfigured = Boolean(lovableApiKey && gmailApiKey);

  if (tableMissing && !gatewayConfigured) {
    return {
      ok: false,
      code: "unconfigured",
      message: "Lovable Gmail connector is not configured in this environment yet.",
    };
  }

  const { to, subject, bodyText } = buildPurchaseOrderEmailPayload(
    printable,
    businessName,
    currencyCode,
  );
  const mime = buildRfc2822MimeMessage({
    to,
    subject,
    bodyText,
    from: row?.google_email ?? null,
  });
  const raw = encodeBase64UrlUtf8(mime);

  let targetBaseUrl: string | null = null;
  let headers: Record<string, string> | null = null;

  if (row?.provider_access_token || row?.provider_refresh_token) {
    let token = row.provider_access_token;
    const expiresAtMs = row.token_expires_at ? Date.parse(row.token_expires_at) : NaN;
    const isExpired =
      !token || (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now() + 60_000);
    if (isExpired && row.provider_refresh_token) {
      token = await refreshGoogleAccessToken(
        admin,
        input.userId,
        row.provider_refresh_token,
        fetchImpl,
      );
    }
    if (!token) {
      return {
        ok: false,
        code: "reconnect_required",
        message:
          "Your Gmail session expired. Reconnect Gmail with Lovable or use Gmail web compose.",
      };
    }
    targetBaseUrl = GMAIL_API_BASE;
    headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
  } else if (gatewayConfigured && row?.broker_source === "lovable_gateway" && row.google_email) {
    targetBaseUrl = GMAIL_GATEWAY_BASE;
    headers = {
      Authorization: `Bearer ${lovableApiKey}`,
      "X-Connection-Api-Key": gmailApiKey!,
      "X-App-User-Id": input.userId,
      "Content-Type": "application/json",
    };
  } else {
    return {
      ok: false,
      code: "not_connected",
      message: "Connect your Gmail account with Lovable first, or open Gmail web compose.",
    };
  }

  let draftRes = await fetchImpl(`${targetBaseUrl}/gmail/v1/users/me/drafts`, {
    method: "POST",
    headers,
    body: JSON.stringify({ message: { raw } }),
  });

  if (draftRes.status === 401 && row?.provider_refresh_token && targetBaseUrl === GMAIL_API_BASE) {
    const refreshed = await refreshGoogleAccessToken(
      admin,
      input.userId,
      row.provider_refresh_token,
      fetchImpl,
    );
    if (refreshed) {
      draftRes = await fetchImpl(`${targetBaseUrl}/gmail/v1/users/me/drafts`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${refreshed}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: { raw } }),
      });
    }
  }

  if (draftRes.status === 401 || draftRes.status === 403) {
    return {
      ok: false,
      code: "reconnect_required",
      message:
        "Gmail compose permission is missing or expired. Reconnect your Gmail account with Lovable or continue in Gmail web compose.",
    };
  }

  if (!draftRes.ok) {
    const errText = await draftRes.text().catch(() => "");
    return {
      ok: false,
      code: "provider_error",
      message: `Could not create Gmail draft (${draftRes.status}). ${errText ? errText.slice(0, 140) : "Try Gmail web compose below."}`,
    };
  }

  const draftJson = (await draftRes.json().catch(() => null)) as {
    id?: string;
    message?: { id?: string };
  } | null;

  const draftId = String(draftJson?.id ?? "").trim();
  const messageId = draftJson?.message?.id ? String(draftJson.message.id).trim() : null;
  if (!draftId) {
    return {
      ok: false,
      code: "provider_error",
      message: "Gmail did not return a draft ID. Try Gmail web compose instead.",
    };
  }

  return {
    ok: true,
    draftId,
    messageId,
    gmailDraftUrl: buildGmailDraftOpenUrl(messageId || draftId),
    connectedEmail: row?.google_email ?? null,
  };
}
