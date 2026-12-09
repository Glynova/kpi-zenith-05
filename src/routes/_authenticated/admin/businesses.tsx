import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Store } from "lucide-react";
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
import { adminBusinesses } from "@/lib/platform-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/businesses")({
  component: AdminBusinessesPage,
});

function AdminBusinessesPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const query = useQuery({
    queryKey: ["admin", "businesses"],
    queryFn: () => adminBusinesses(),
  });

  if (query.isLoading) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Shops" backTo="/admin" />
        <ShopLoadingState label="Loading shops..." />
      </PageStage>
    );
  }

  if (query.isError) {
    return (
      <PageStage size="balanced">
        <BackHeader title="Shops" backTo="/admin" />
        <PortalErrorState error={query.error} />
      </PageStage>
    );
  }

  const rows = (query.data?.businesses ?? []) as Array<{
    id: string;
    name: string;
    city?: string | null;
    country?: string | null;
    plan: string;
    status: string;
    members: number;
  }>;

  const q = search.trim().toLowerCase();
  const filtered = rows.filter(
    (s) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      (s.city ?? "").toLowerCase().includes(q) ||
      s.plan.toLowerCase().includes(q),
  );

  return (
    <PageStage size="balanced">
      <BackHeader
        title="Shops"
        subtitle={`${rows.length} registered shop${rows.length === 1 ? "" : "s"}`}
        backTo="/admin"
      />
      <SearchField value={search} onChange={setSearch} placeholder="Search shops or cities" />

      {filtered.length === 0 ? (
        <PortalGuidanceCard
          icon={Store}
          title={rows.length === 0 ? "No shops created yet" : "No matching shops"}
          description={
            rows.length === 0
              ? "When shop owners complete signup and workspace setup, their businesses appear here."
              : "Try clearing your search filter."
          }
          actionLabel={rows.length === 0 ? "Back to admin overview" : "Clear search"}
          onAction={() => (rows.length === 0 ? navigate({ to: "/admin" }) : setSearch(""))}
        />
      ) : (
        <GroupCard>
          {filtered.map((s) => (
            <ListRow
              key={s.id}
              leading={
                <IconTile tone="blue">
                  <Store className="size-5" />
                </IconTile>
              }
              title={s.name}
              subtitle={`${s.city || s.country || "No location"} · ${s.plan} · ${s.members} member${s.members === 1 ? "" : "s"}`}
              trailing={
                <StatusPill
                  tone={
                    s.status === "active"
                      ? "green"
                      : s.status === "trialing"
                        ? "amber"
                        : s.status === "past_due"
                          ? "red"
                          : "slate"
                  }
                >
                  {s.status}
                </StatusPill>
              }
            />
          ))}
        </GroupCard>
      )}
    </PageStage>
  );
}
