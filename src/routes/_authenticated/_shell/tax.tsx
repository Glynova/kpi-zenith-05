import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/page-header";

export const Route = createFileRoute("/_authenticated/_shell/tax")({
  component: () => (
    <div className="shop-page-gutter space-y-6">
      <PageHeader title="Tax" />
      <div className="shop-card space-y-3 p-6 text-sm text-muted-foreground">
        <p>This route file was not included in the imported repository snapshot.</p>
        <Link to="/settings" className="inline-flex font-semibold text-primary underline">
          Open Settings
        </Link>
      </div>
    </div>
  ),
});
