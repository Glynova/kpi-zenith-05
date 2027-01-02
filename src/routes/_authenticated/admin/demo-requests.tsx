import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/page-header";

export const Route = createFileRoute("/_authenticated/admin/demo-requests")({
  component: () => (
    <div className="shop-page-gutter space-y-6">
      <PageHeader title="Demo Requests" showUtilities={false} />
      <div className="shop-card space-y-3 p-6 text-sm text-muted-foreground">
        <p>This admin route file was not included in the imported repository snapshot.</p>
        <Link to="/admin" className="inline-flex font-semibold text-primary underline">
          Back to Admin Overview
        </Link>
      </div>
    </div>
  ),
});
