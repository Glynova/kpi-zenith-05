import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  SearchField,
  ShopLoadingState,
  StatusPill,
} from "@/components/shop-ui";
import { PortalErrorState, PortalGuidanceCard } from "@/components/portal-states";
import { adminUsers } from "@/lib/platform-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/users")({
  component: AdminUsersPage,
});

function AdminUsersPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => adminUsers(),
  });

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Users" backTo="/admin" />
        <ShopLoadingState label="Loading users..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Users" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const users = (query.data?.users ?? []) as Array<{
    id: string;
    full_name?: string | null;
    email?: string | null;
    memberships?: Array<{ business_name?: string; role?: string; status?: string }>;
  }>;

  const q = search.trim().toLowerCase();
  const filtered = users.filter((u) => {
    if (!q) return true;
    const name = (u.full_name ?? "").toLowerCase();
    const email = (u.email ?? "").toLowerCase();
    return name.includes(q) || email.includes(q);
  });

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Users"
        subtitle={`${users.length} registered account${users.length === 1 ? "" : "s"}`}
        backTo="/admin"
      />
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="Search users by name or email"
      />

      {filtered.length === 0 ? (
        <PortalGuidanceCard
          icon={Users}
          title={users.length === 0 ? "No user profiles yet" : "No matching users"}
          description={
            users.length === 0
              ? "Registered shop owners and invited staff members appear here once created."
              : "Try clearing your search filter."
          }
          actionLabel={users.length === 0 ? "Back to admin overview" : "Clear search"}
          onAction={() => (users.length === 0 ? navigate({ to: "/admin" }) : setSearch(""))}
        />
      ) : (
        <GroupCard>
          {filtered.map((u) => {
            const displayName = u.full_name?.trim() || u.email?.split("@")[0] || "Account";
            const primary = u.memberships?.[0];
            const roleLabel = primary?.role ? primary.role.replace(/_/g, " ") : "No shop yet";
            return (
              <ListRow
                key={u.id}
                leading={
                  <IconTile tone="blue" rounded="full">
                    {displayName.slice(0, 2).toUpperCase()}
                  </IconTile>
                }
                title={displayName}
                subtitle={
                  primary?.business_name
                    ? `${u.email ?? "No email"} · ${primary.business_name}`
                    : (u.email ?? "No email")
                }
                trailing={<StatusPill tone="slate">{roleLabel}</StatusPill>}
              />
            );
          })}
        </GroupCard>
      )}
    </PageStage>
  );
}
