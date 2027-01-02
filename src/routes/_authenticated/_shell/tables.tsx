import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { TablesProductionWorkspace } from "@/components/tables-production-workspace";

export const Route = createFileRoute("/_authenticated/_shell/tables")({
  component: TablesPage,
});

function TablesPage() {
  const navigate = useNavigate();

  return (
    <TablesProductionWorkspace
      onBack={() => void navigate({ to: "/pos" })}
      onGoToSell={() => void navigate({ to: "/pos" })}
      onChargeTable={() => void navigate({ to: "/pos" })}
    />
  );
}
