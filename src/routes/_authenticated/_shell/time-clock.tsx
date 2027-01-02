import { createFileRoute, Link } from "@tanstack/react-router";
import { PageHeader } from "@/components/page-header";

export const Route = createFileRoute("/_authenticated/_shell/time-clock")({
  component: () => (
    <div className="shop-page-gutter space-y-6">
      <PageHeader title="Time Clock" />
      <div className="shop-card space-y-3 p-6 text-sm text-muted-foreground">
        <p>This route file was not included in the imported repository snapshot.</p>
        <Link to="/attendance" className="inline-flex font-semibold text-primary underline">
          Open Attendance
        </Link>
      </div>
    </div>
  ),
});
