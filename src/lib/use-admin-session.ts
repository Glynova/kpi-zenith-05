import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  getAdminCapabilities,
  normalizePlatformAdminRole,
  type AdminCapabilities,
  type PlatformAdminRole,
} from "@/lib/admin-roles";
import { hasConfiguredSupabaseEnv } from "@/lib/env";
import {
  getAdminAuthConfigStatus,
  getPlatformAdminSession,
  recheckAdminAuthConfigStatus,
} from "@/lib/platform-auth.functions";

export function useAdminSession() {
  const configured = hasConfiguredSupabaseEnv();
  const queryClient = useQueryClient();

  const configQuery = useQuery({
    queryKey: ["admin", "config-status"],
    queryFn: () => getAdminAuthConfigStatus(),
    retry: false,
    staleTime: 30_000,
  });

  const sessionQuery = useQuery({
    queryKey: ["admin", "session"],
    queryFn: () => getPlatformAdminSession(),
    enabled: configured,
    retry: false,
    staleTime: 60_000,
  });

  const configStatus = configQuery.data ?? null;
  const sessionConfigIssue = sessionQuery.data?.adminConfigIssue ?? null;
  const hasConfigError = Boolean(
    sessionConfigIssue ||
    (configStatus &&
      (!configStatus.configured ||
        configStatus.keyKind === "publishable_mistake" ||
        configStatus.adminProbeStatus === "invalid_key")),
  );

  const isPlatformAdmin = configured && Boolean(sessionQuery.data?.isPlatformAdmin);
  const role: PlatformAdminRole | null = isPlatformAdmin
    ? normalizePlatformAdminRole(sessionQuery.data?.role, { hasAnySuperadmin: true })
    : null;
  const capabilities: AdminCapabilities =
    (sessionQuery.data?.capabilities as AdminCapabilities | null | undefined) ??
    getAdminCapabilities(role ?? "readonly");

  const refetch = useCallback(async () => {
    const freshConfig = await recheckAdminAuthConfigStatus().catch(() => null);
    if (freshConfig) {
      queryClient.setQueryData(["admin", "config-status"], freshConfig);
    } else {
      await configQuery.refetch();
    }
    if (configured) {
      return sessionQuery.refetch();
    }
    return undefined;
  }, [configQuery, configured, queryClient, sessionQuery]);

  return {
    ...sessionQuery,
    isLoading: configQuery.isLoading || (configured && sessionQuery.isLoading),
    isPlatformAdmin,
    role,
    capabilities,
    email: sessionQuery.data?.email ?? null,
    userId: sessionQuery.data?.userId ?? null,
    needsBootstrap: Boolean(sessionQuery.data?.needsBootstrap),
    adminConfigured: Boolean(sessionQuery.data?.adminConfigured),
    adminConfigIssue: sessionConfigIssue,
    configStatus,
    hasConfigError,
    refetch,
  };
}
