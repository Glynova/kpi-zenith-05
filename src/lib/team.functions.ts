/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { readServerEnv } from "@/lib/env";
import { z } from "zod";
import { APP_URL, buildInviteUrl } from "@/lib/invite-links";
import { hashInviteToken, isInviteToken, validateInvite } from "@/lib/invite-validation";
import { hasCurrentSeatSubscription, hasTeamSeatCapacity } from "@/lib/team-seat-limit";
import type { Database } from "@/integrations/supabase/types";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const ASSIGNABLE = [
  "admin",
  "manager",
  "accountant",
  "hr",
  "cashier",
  "inventory_staff",
  "warehouse_staff",
  "employee",
  "auditor",
] as const;

type InviteSignupResult =
  | { ok: true; businessId: string; session: { access_token: string; refresh_token: string } }
  | { ok: false; code: string; message: string };

function supabaseFetch(apiKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    if (
      (apiKey.startsWith("sb_publishable_") || apiKey.startsWith("sb_secret_")) &&
      headers.get("Authorization") === `Bearer ${apiKey}`
    ) {
      headers.delete("Authorization");
    }
    headers.set("apikey", apiKey);
    return fetch(input, { ...init, headers });
  };
}

export const inviteSignup = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({
        token: z.string(),
        email: z.string().email(),
        password: z.string().min(8).max(72),
        fullName: z.string().trim().min(1).max(120),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<InviteSignupResult> => {
    const token = data.token.trim();
    const email = data.email.trim().toLowerCase();
    if (!isInviteToken(token)) {
      return { ok: false, code: "invalid", message: "This invitation link is not valid." };
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const tokenHash = await hashInviteToken(token);
    const { data: invite, error: lookupError } = await (supabaseAdmin as any)
      .from("team_invitations")
      .select("email, status, expires_at")
      .eq("token_hash", tokenHash)
      .maybeSingle();
    if (lookupError) {
      return {
        ok: false,
        code: "invite_lookup_failed",
        message: "Could not validate this invitation. Please try again.",
      };
    }

    const invalidReason = validateInvite(invite, email);
    if (invalidReason) {
      const messages = {
        invalid: "This invitation link is not valid.",
        used: "This invitation was already used or cancelled.",
        expired: "This invitation has expired. Ask the workspace owner for a new link.",
        email_mismatch: "This invitation was sent to a different email address.",
      };
      return { ok: false, code: invalidReason, message: messages[invalidReason] };
    }

    const { data: created, error: createError } = await (
      supabaseAdmin as any
    ).auth.admin.createUser({
      email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.fullName.trim() },
    });
    if (createError || !created?.user) {
      if (
        createError?.code === "email_exists" ||
        /already (registered|exists)/i.test(createError?.message ?? "")
      ) {
        return {
          ok: false,
          code: "account_exists",
          message: "An account already exists for this email. Sign in to accept the invitation.",
        };
      }
      return {
        ok: false,
        code: "account_creation_failed",
        message: createError?.message ?? "Could not create this account.",
      };
    }

    try {
      const supabaseUrl = readServerEnv("SUPABASE_URL");
      const publishableKey = readServerEnv("SUPABASE_PUBLISHABLE_KEY");
      if (!supabaseUrl || !publishableKey) {
        throw new Error("Supabase public client configuration is missing.");
      }
      const { createClient } = await import("@supabase/supabase-js");
      const userClient = createClient<Database>(supabaseUrl, publishableKey, {
        global: { fetch: supabaseFetch(publishableKey) },
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });

      const { data: authData, error: signInError } = await userClient.auth.signInWithPassword({
        email,
        password: data.password,
      });
      if (signInError || !authData.session) {
        throw new Error(signInError?.message ?? "Could not sign in the new account.");
      }

      const { data: businessId, error: acceptError } = await userClient.rpc(
        "accept_team_invitation",
        { _token: token },
      );
      if (acceptError || typeof businessId !== "string") {
        throw new Error(acceptError?.message ?? "Could not accept this invitation.");
      }

      return {
        ok: true,
        businessId,
        session: {
          access_token: authData.session.access_token,
          refresh_token: authData.session.refresh_token,
        },
      };
    } catch (error) {
      await (supabaseAdmin as any).auth.admin.deleteUser(created.user.id);
      return {
        ok: false,
        code: "invite_acceptance_failed",
        message:
          error instanceof Error
            ? error.message
            : "Could not finish joining this workspace. Please try again.",
      };
    }
  });

async function assertAdmin(supabase: any, userId: string, businessId: string) {
  const { data, error } = await supabase
    .from("user_businesses")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !["owner", "admin"].includes(data.role)) {
    throw new Error("Only owners and admins can manage the team");
  }
  return data.role as string;
}

async function assertTeamSeatCapacity(admin: any, businessId: string) {
  const { data: subscription, error: subscriptionError } = await admin
    .from("subscriptions")
    .select("plan_id, status, trial_ends_at")
    .eq("business_id", businessId)
    .in("status", ["trialing", "active", "past_due"])
    .maybeSingle();
  if (subscriptionError) throw new Error("Could not verify the team's subscription limits.");
  let planId = hasCurrentSeatSubscription(subscription, Date.now()) ? subscription?.plan_id : null;
  if (!planId) {
    const { data: freePlan, error: freePlanError } = await admin
      .from("subscription_plans")
      .select("id")
      .eq("slug", "free")
      .maybeSingle();
    if (freePlanError || !freePlan)
      throw new Error("Could not verify the team's subscription limits.");
    planId = freePlan.id;
  }

  const { data: entitlement, error: entitlementError } = await admin
    .from("plan_entitlements")
    .select("enabled, limit_value")
    .eq("plan_id", planId)
    .eq("feature_key", "max_users")
    .maybeSingle();
  if (entitlementError) throw new Error("Could not verify the team's seat allowance.");
  if (!entitlement) return;
  if (!entitlement.enabled) throw new Error("This plan does not allow additional team members.");
  const limit = entitlement.limit_value == null ? null : Number(entitlement.limit_value);
  if (limit === null) return;

  const now = new Date().toISOString();
  const [members, invites] = await Promise.all([
    admin
      .from("user_businesses")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("status", "active"),
    admin
      .from("team_invitations")
      .select("id", { count: "exact", head: true })
      .eq("business_id", businessId)
      .eq("status", "pending")
      .gt("expires_at", now),
  ]);
  if (members.error || invites.error || members.count === null || invites.count === null) {
    throw new Error("Could not verify the team's current seat usage.");
  }
  if (!hasTeamSeatCapacity(members.count, invites.count, limit)) {
    throw new Error("This business has reached its team member limit.");
  }
}

export const listTeam = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await (supabaseAdmin as any)
      .from("user_businesses")
      .select("id, user_id, role, status, created_at")
      .eq("business_id", data.businessId)
      .order("created_at");
    if (error) throw new Error(error.message);
    // No FK between memberships and profiles, so join in code.
    const ids = (rows ?? []).map((r: any) => r.user_id);
    const { data: profs } = ids.length
      ? await (supabaseAdmin as any).from("profiles").select("id, email, full_name").in("id", ids)
      : { data: [] };
    const byId = new Map((profs ?? []).map((p: any) => [p.id, p]));
    return (rows ?? []).map((r: any) => {
      const p: any = byId.get(r.user_id);
      return {
        id: r.id,
        user_id: r.user_id,
        role: r.role,
        status: r.status,
        email: p?.email ?? null,
        full_name: p?.full_name ?? null,
      };
    });
  });

export type BusinessAccountDirectoryItem = {
  userId: string;
  fullName: string | null;
  email: string | null;
};

export const listBusinessAccountDirectory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<BusinessAccountDirectoryItem[]> => {
    const { data: membership, error: memberError } = await (context.supabase as any)
      .from("user_businesses")
      .select("id")
      .eq("business_id", data.businessId)
      .eq("user_id", context.userId)
      .eq("status", "active")
      .maybeSingle();
    if (memberError) throw new Error(memberError.message);
    if (!membership) {
      throw new Error("You do not have access to this business.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await (supabaseAdmin as any)
      .from("user_businesses")
      .select("user_id")
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);

    const uniqueIds = Array.from(
      new Set(
        (rows ?? [])
          .map((r: any) => (typeof r.user_id === "string" ? r.user_id.trim() : ""))
          .filter(Boolean),
      ),
    ) as string[];
    if (uniqueIds.length === 0) return [];

    const { data: profs, error: profError } = await (supabaseAdmin as any)
      .from("profiles")
      .select("id, full_name, email")
      .in("id", uniqueIds);
    if (profError) throw new Error(profError.message);

    const byId = new Map<string, any>((profs ?? []).map((p: any) => [String(p.id), p]));
    return uniqueIds.map((userId) => {
      const profile = byId.get(userId);
      return {
        userId,
        fullName: profile?.full_name ? String(profile.full_name) : null,
        email: profile?.email ? String(profile.email) : null,
      };
    });
  });

function newToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256Hex(v: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Creates (or re-issues) a pending invitation and returns a one-time join link.
 * Only the token hash is stored; the raw token exists only in the returned link.
 */
export const addTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        email: z.string().email(),
        role: z.enum(ASSIGNABLE),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as any;
    const { assertServerActiveSubscription } = await import("@/lib/subscription-guard.server");
    await assertServerActiveSubscription(admin, data.businessId);
    const token = newToken();
    const link = buildInviteUrl(token, process.env["APP_URL"] || APP_URL);
    const email = data.email.trim().toLowerCase();

    const { data: profile } = await admin
      .from("profiles")
      .select("id")
      .ilike("email", email)
      .maybeSingle();
    if (profile) {
      const { data: existing } = await admin
        .from("user_businesses")
        .select("id, status")
        .eq("business_id", data.businessId)
        .eq("user_id", profile.id)
        .maybeSingle();
      if (existing?.status === "active") throw new Error("That person is already on your team");
    }

    const token_hash = await sha256Hex(token);
    const expires_at = new Date(Date.now() + 7 * 864e5).toISOString();
    const { data: pending } = await admin
      .from("team_invitations")
      .select("id")
      .eq("business_id", data.businessId)
      .ilike("email", email)
      .eq("status", "pending")
      .maybeSingle();
    if (!pending) await assertTeamSeatCapacity(admin, data.businessId);
    const { error } = pending
      ? await admin
          .from("team_invitations")
          .update({
            token_hash,
            role: data.role,
            expires_at,
            invited_by: context.userId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", pending.id)
      : await admin.from("team_invitations").insert({
          business_id: data.businessId,
          email,
          role: data.role,
          token_hash,
          expires_at,
          invited_by: context.userId,
        });
    if (error) throw new Error("Could not create the invitation");
    return { ok: true, email, link, reissued: !!pending, hasAccount: !!profile };
  });

export const listInvitations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { data: rows, error } = await (context.supabase as any)
      .from("team_invitations")
      .select("id, email, role, status, expires_at, created_at")
      .eq("business_id", data.businessId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (rows ?? []) as Array<{
      id: string;
      email: string;
      role: string;
      status: string;
      expires_at: string;
    }>;
  });

export const revokeInvitation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: z.string().uuid(), invitationId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertServerActiveSubscription } = await import("@/lib/subscription-guard.server");
    await assertServerActiveSubscription(supabaseAdmin as any, data.businessId);
    const { error } = await (supabaseAdmin as any)
      .from("team_invitations")
      .update({ status: "revoked", updated_at: new Date().toISOString() })
      .eq("id", data.invitationId)
      .eq("business_id", data.businessId)
      .eq("status", "pending");
    if (error) throw new Error("Could not cancel the invitation");
    return { ok: true };
  });

export const updateTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().uuid(),
        memberId: z.string().uuid(),
        role: z.enum(ASSIGNABLE).optional(),
        status: z.enum(["active", "suspended"]).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertServerActiveSubscription } = await import("@/lib/subscription-guard.server");
    await assertServerActiveSubscription(supabaseAdmin as any, data.businessId);
    const { data: member } = await (supabaseAdmin as any)
      .from("user_businesses")
      .select("id, role, user_id")
      .eq("id", data.memberId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!member) throw new Error("Member not found");
    if (member.role === "owner") throw new Error("The business owner cannot be modified");

    const patch: Record<string, string> = {};
    if (data.role) patch.role = data.role;
    if (data.status) patch.status = data.status;
    if (!Object.keys(patch).length) return { ok: true };

    const { error } = await (supabaseAdmin as any)
      .from("user_businesses")
      .update(patch)
      .eq("id", data.memberId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const removeTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: z.string().uuid(), memberId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId, data.businessId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertServerActiveSubscription } = await import("@/lib/subscription-guard.server");
    await assertServerActiveSubscription(supabaseAdmin as any, data.businessId);
    const { data: member } = await (supabaseAdmin as any)
      .from("user_businesses")
      .select("id, role, user_id")
      .eq("id", data.memberId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (!member) throw new Error("Member not found");
    if (member.role === "owner") throw new Error("The business owner cannot be removed");
    if (member.user_id === context.userId) throw new Error("You cannot remove yourself");

    const { error } = await (supabaseAdmin as any)
      .from("user_businesses")
      .delete()
      .eq("id", data.memberId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
