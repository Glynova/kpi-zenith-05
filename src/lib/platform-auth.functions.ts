/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Platform-admin authentication + authorization server functions.
 *
 * Authorization is always resolved server-side from public.platform_admins
 * (status = 'active'). Client state never grants access — every admin server
 * function re-verifies membership before touching privileged data.
 */
import { createServerFn } from "@tanstack/react-start";
import {
  classifySupabaseServiceRoleKey,
  readServerEnv,
  readServerSupabaseEnv,
  type SupabaseServiceRoleKeyKind,
} from "@/lib/env";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  isMissingSchemaTableError,
  MISSING_ADMIN_TABLE_WARNING,
} from "@/lib/schema-cache-fallback";

export type AdminConfigIssue = {
  status: "unconfigured" | "invalid_key" | "unreachable";
  missingKeys: string[];
  keyKind: SupabaseServiceRoleKeyKind;
  message: string;
};

const AUDIT_ACTIONS = [
  "admin_login_success",
  "admin_login_failed",
  "admin_access_denied",
  "admin_portal_access",
  "admin_logout",
  "admin_bootstrap",
] as const;

async function writeAudit(row: {
  user_id?: string | null;
  email?: string | null;
  action: (typeof AUDIT_ACTIONS)[number];
  success: boolean;
  detail?: Record<string, unknown> | null;
}) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).from("platform_admin_audit").insert({
      user_id: row.user_id ?? null,
      email: row.email ? row.email.slice(0, 200) : null,
      action: row.action,
      success: row.success,
      detail: row.detail ?? null,
    });
  } catch {
    /* auditing must never break the auth flow */
  }
}

export function buildUnprivilegedAdminSession(userId: string) {
  return {
    isPlatformAdmin: false as const,
    role: null,
    capabilities: null,
    email: null,
    userId,
    needsBootstrap: false,
    adminConfigured: false,
    adminConfigIssue: null as AdminConfigIssue | null,
  };
}

/**
 * Non-secret diagnostic check for the Admin Portal Supabase configuration.
 * Never returns secret values, raw keys, or stack traces.
 */
export const getAdminAuthConfigStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { inspectAdminSupabaseHealth } = await import("@/lib/supabase-recovery.server");
  return inspectAdminSupabaseHealth({ probe: true });
});

/** Forces a fresh server-side probe of the Supabase service role configuration. */
export const recheckAdminAuthConfigStatus = createServerFn({ method: "POST" }).handler(async () => {
  const { inspectAdminSupabaseHealth } = await import("@/lib/supabase-recovery.server");
  return inspectAdminSupabaseHealth({ probe: true, forceRefresh: true });
});

/** Who am I, from the platform-admin perspective? Server-authoritative. */
export const getPlatformAdminSession = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("platform_admins")
      .select("user_id, role, status")
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();
    if (error) {
      if (isMissingSchemaTableError(error, "platform_admins")) {
        throw new Error(MISSING_ADMIN_TABLE_WARNING);
      }
      throw new Error(error.message);
    }

    if (!data) {
      return buildUnprivilegedAdminSession(context.userId as string);
    }

    const { url, publishableKey, serviceRoleKey } = readServerSupabaseEnv();
    const keyKind = classifySupabaseServiceRoleKey(serviceRoleKey);
    const missingKeys = [
      ...(!url ? ["SUPABASE_URL"] : []),
      ...(!publishableKey ? ["SUPABASE_PUBLISHABLE_KEY"] : []),
      ...(!serviceRoleKey ? ["SUPABASE_SERVICE_ROLE_KEY"] : []),
    ];
    let adminConfigured = missingKeys.length === 0 && keyKind !== "publishable_mistake";
    let adminConfigIssue: AdminConfigIssue | null = null;

    if (missingKeys.length > 0) {
      adminConfigIssue = {
        status: "unconfigured",
        missingKeys,
        keyKind,
        message: `Missing required server secret(s): ${missingKeys.join(", ")}. Set them in Settings > Secrets.`,
      };
    } else if (keyKind === "publishable_mistake") {
      adminConfigIssue = {
        status: "invalid_key",
        missingKeys: [],
        keyKind,
        message:
          "SUPABASE_SERVICE_ROLE_KEY looks like a publishable or anon key. Replace it in Settings > Secrets with the Supabase service role / secret key.",
      };
    }

    let activeAdminCount: number | null = null;
    let resolvedRole: import("@/lib/admin-roles").PlatformAdminRole | null = null;
    let capabilities: import("@/lib/admin-roles").AdminCapabilities | null = null;

    if (adminConfigured) {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { count, error: countError } = await (supabaseAdmin as any)
          .from("platform_admins")
          .select("user_id", { count: "exact", head: true })
          .eq("status", "active");
        if (countError) throw countError;
        activeAdminCount = count ?? 0;

        const { resolvePlatformAdminAccess } = await import("@/lib/admin-team.server");
        const resolved = await resolvePlatformAdminAccess(supabaseAdmin as any, context.userId);
        if (resolved) {
          resolvedRole = resolved.role;
          capabilities = resolved.capabilities;
        }
      } catch (err) {
        const { isSupabaseKeyOrAuthError } = await import("@/lib/supabase-recovery.server");
        const isKeyErr = isSupabaseKeyOrAuthError(err);
        adminConfigured = false;
        adminConfigIssue = {
          status: isKeyErr ? "invalid_key" : "unreachable",
          missingKeys: [],
          keyKind,
          message: isKeyErr
            ? "Supabase rejected the configured SUPABASE_SERVICE_ROLE_KEY. Verify the latest service role / secret key in Settings > Secrets."
            : "Could not reach Supabase with the server admin key. Check SUPABASE_URL and retry.",
        };
      }
    }

    if (!resolvedRole || !capabilities) {
      const { getAdminCapabilities, normalizePlatformAdminRole } =
        await import("@/lib/admin-roles");
      resolvedRole = normalizePlatformAdminRole(data.role, { hasAnySuperadmin: false });
      capabilities = getAdminCapabilities(resolvedRole);
    }

    return {
      isPlatformAdmin: true,
      role: resolvedRole,
      capabilities,
      email: (context.claims as any)?.email ?? null,
      userId: context.userId as string,
      /** True when nobody has claimed the platform yet (first-admin setup). */
      needsBootstrap: adminConfigured ? (activeAdminCount ?? 0) === 0 : false,
      adminConfigured,
      adminConfigIssue,
    };
  });

/**
 * Records an admin auth event for the signed-in caller. Identity (user id and
 * email) is taken from the verified session, never from the request body, and
 * only post-sign-in actions are accepted so entries cannot be forged.
 */
export const logAdminAuthEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        action: z.enum([
          "admin_access_denied",
          "admin_login_success",
          "admin_portal_access",
          "admin_logout",
        ]),
        reason: z.string().max(300).optional(),
        path: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: me } = await context.supabase
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();
    const isAdmin = !!me;
    // Success-type events are only recorded when the server confirms admin status.
    const success = data.action !== "admin_access_denied" && isAdmin;
    const action =
      data.action !== "admin_access_denied" && !isAdmin ? "admin_access_denied" : data.action;
    await writeAudit({
      user_id: context.userId,
      email: ((context.claims as any)?.email ?? null) as string | null,
      action,
      success,
      detail: { reason: data.reason ?? null, path: data.path ?? null },
    });
    return { ok: true };
  });

/**
 * Safe initial-admin setup. No credentials live in source:
 *  - the caller's verified email must appear in public.platform_admin_allowlist
 *    (a database trigger enforces the same rule on every insert/activation);
 *  - if an active platform admin already exists, a bootstrap token matching the
 *    PLATFORM_ADMIN_BOOTSTRAP_TOKEN server secret is required as well.
 */
export const bootstrapPlatformAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ token: z.string().max(300).optional() }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { assertSupabaseAdminReady } = await import("@/lib/supabase-recovery.server");
    assertSupabaseAdminReady();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const claims = context.claims as any;
    const email = (claims?.email ?? null) as string | null;
    const emailVerified = claims?.email_verified !== false;

    const deny = async (reason: string, message: string) => {
      await writeAudit({
        user_id: context.userId,
        email,
        action: "admin_bootstrap",
        success: false,
        detail: { reason },
      });
      throw new Error(message);
    };

    // Identity allowlist: only explicitly listed addresses may ever be granted
    // platform administration, regardless of workspace role.
    if (!email || !emailVerified) {
      await deny("unverified_email", "A verified email address is required.");
    }
    const { data: allowed } = await admin
      .from("platform_admin_allowlist")
      .select("email")
      .ilike("email", email!)
      .maybeSingle();
    if (!allowed) {
      await deny("not_allowlisted", "This account is not authorized for platform administration.");
    }

    const { count } = await admin
      .from("platform_admins")
      .select("user_id", { count: "exact", head: true })
      .eq("status", "active");

    if ((count ?? 0) > 0) {
      const expected = readServerEnv("PLATFORM_ADMIN_BOOTSTRAP_TOKEN");
      if (!expected || !data.token || data.token !== expected) {
        await deny(
          "invalid_or_missing_bootstrap_token",
          "The platform already has an administrator. A valid bootstrap token is required.",
        );
      }
    }

    const { error } = await admin
      .from("platform_admins")
      .upsert(
        { user_id: context.userId, role: "superadmin", status: "active" },
        { onConflict: "user_id" },
      );
    if (error) throw new Error(error.message);

    await writeAudit({
      user_id: context.userId,
      email,
      action: "admin_bootstrap",
      success: true,
      detail: { first_admin: (count ?? 0) === 0 },
    });
    return { ok: true };
  });

/** Recent platform-admin auth/access audit entries (admins only). */
export const listAdminAuthAudit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: me } = await context.supabase
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();
    if (!me) throw new Error("Forbidden");
    const { data, error } = await context.supabase
      .from("platform_admin_audit")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      if (isMissingSchemaTableError(error, "platform_admin_audit")) {
        return { entries: [], warning: MISSING_ADMIN_TABLE_WARNING };
      }
      throw new Error(error.message);
    }
    return { entries: data ?? [] };
  });
