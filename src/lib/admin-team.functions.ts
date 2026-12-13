/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PLATFORM_ADMIN_ROLES } from "@/lib/admin-roles";

function readServerRequestOrigin(): string | undefined {
  try {
    const originHeader = getRequestHeader("origin")?.trim();
    if (originHeader) return originHeader;

    const forwardedHost = getRequestHeader("x-forwarded-host")?.split(",")[0]?.trim();
    if (forwardedHost) {
      const forwardedProto =
        getRequestHeader("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
      return `${forwardedProto}://${forwardedHost}`;
    }

    const hostHeader = getRequestHeader("host")?.split(",")[0]?.trim();
    if (hostHeader) {
      const isLocal = hostHeader.startsWith("localhost") || hostHeader.startsWith("127.0.0.1");
      return `${isLocal ? "http" : "https"}://${hostHeader}`;
    }

    const req = getRequest();
    if (req?.url) {
      return new URL(req.url).origin;
    }
  } catch {
    // Ignore when executed outside an active HTTP request
  }
  return undefined;
}

async function loadServiceAdmin() {
  const { assertSupabaseAdminReady } = await import("@/lib/supabase-recovery.server");
  assertSupabaseAdminReady();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

async function verifyCallerAdmin(context: any) {
  const { data, error } = await context.supabase
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", context.userId)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
  return loadServiceAdmin();
}

export const adminTeamList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await verifyCallerAdmin(context);
    const { listAdminTeamData } = await import("@/lib/admin-team.server");
    return listAdminTeamData(admin, context.userId);
  });

export const adminTeamPromoteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        targetUserId: z.string().uuid(),
        role: z.enum(PLATFORM_ADMIN_ROLES),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await verifyCallerAdmin(context);
    const { promoteUserToPlatformAdmin } = await import("@/lib/admin-team.server");
    return promoteUserToPlatformAdmin(admin, context.userId, data);
  });

export const adminTeamUpdateMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        targetUserId: z.string().uuid(),
        role: z.enum(PLATFORM_ADMIN_ROLES).optional(),
        status: z.enum(["active", "suspended"]).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await verifyCallerAdmin(context);
    const { updateAdminTeamMember } = await import("@/lib/admin-team.server");
    return updateAdminTeamMember(admin, context.userId, data);
  });

export const adminTeamRevokeMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ targetUserId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await verifyCallerAdmin(context);
    const { revokeAdminTeamMember } = await import("@/lib/admin-team.server");
    return revokeAdminTeamMember(admin, context.userId, data.targetUserId);
  });

export const adminTeamCreateInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        email: z.string().email("Enter a valid email address."),
        fullName: z.string().max(120).optional(),
        role: z.enum(PLATFORM_ADMIN_ROLES),
        origin: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await verifyCallerAdmin(context);
    const { createAdminTeamInvite } = await import("@/lib/admin-team.server");
    return createAdminTeamInvite(admin, context.userId, {
      email: data.email,
      fullName: data.fullName,
      role: data.role,
      appUrl: data.origin,
      requestOrigin: readServerRequestOrigin(),
    });
  });

export const adminTeamRotateInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        inviteId: z.string().uuid(),
        origin: z.string().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await verifyCallerAdmin(context);
    const { rotateAdminTeamInvite } = await import("@/lib/admin-team.server");
    return rotateAdminTeamInvite(
      admin,
      context.userId,
      data.inviteId,
      data.origin,
      readServerRequestOrigin(),
    );
  });

export const adminTeamRevokeInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ inviteId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await verifyCallerAdmin(context);
    const { revokeAdminTeamInvite } = await import("@/lib/admin-team.server");
    return revokeAdminTeamInvite(admin, context.userId, data.inviteId);
  });

export const adminTeamLookupInvite = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ token: z.string().min(10).max(200) }).parse(d))
  .handler(async ({ data }) => {
    const admin = await loadServiceAdmin();
    const { lookupAdminTeamInvite } = await import("@/lib/admin-team.server");
    return lookupAdminTeamInvite(admin, data.token);
  });

export const adminTeamAcceptInviteSignup = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        token: z.string().min(10).max(200),
        email: z.string().email(),
        password: z.string().min(8).max(72),
        fullName: z.string().trim().min(1).max(120),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const admin = await loadServiceAdmin();
    const { acceptAdminTeamInviteNewUser } = await import("@/lib/admin-team.server");
    return acceptAdminTeamInviteNewUser(admin, data);
  });

export const adminTeamAcceptInviteSignedIn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ token: z.string().min(10).max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await loadServiceAdmin();
    const claims = context.claims as any;
    const { acceptAdminTeamInviteSignedIn } = await import("@/lib/admin-team.server");
    return acceptAdminTeamInviteSignedIn(
      admin,
      {
        userId: context.userId,
        email: (claims?.email as string | null) ?? null,
        emailVerified: claims?.email_verified !== false,
      },
      data.token,
    );
  });
