import { useQuery } from "@tanstack/react-query";

import {
  getAdminCapabilities,
  normalizePlatformAdminRole,
  type AdminCapabilities,
  type PlatformAdminRole,
} from "@/lib/admin-roles";
import { getPlatformAdminSession } from "@/lib/platform-auth.functions";

export function useAdminSession() {
  const query = useQuery({
    queryKey: ["admin", "session"],
    queryFn: () => getPlatformAdminSession(),
    staleTime: 60_000,
  });

  const isPlatformAdmin = Boolean(query.data?.isPlatformAdmin);
  const role: PlatformAdminRole | null = isPlatformAdmin
    ? normalizePlatformAdminRole(query.data?.role, { hasAnySuperadmin: true })
    : null;
  const capabilities: AdminCapabilities =
    (query.data?.capabilities as AdminCapabilities | null | undefined) ??
    getAdminCapabilities(role ?? "readonly");

  return {
    ...query,
    isPlatformAdmin,
    role,
    capabilities,
    email: query.data?.email ?? null,
    userId: query.data?.userId ?? null,
    needsBootstrap: Boolean(query.data?.needsBootstrap),
  };
}
