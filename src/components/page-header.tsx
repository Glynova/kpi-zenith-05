import type { ReactNode } from "react";

import { EmptyIllustration, type IllustrationKind } from "@/components/empty-illustration";
import { WorkspaceUtilityActions } from "@/components/workspace-header";

export function PageHeader({
  title,
  actions,
  showUtilities = true,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  showUtilities?: boolean;
}) {
  return (
    <header className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="shop-title-fluid break-words font-display font-extrabold leading-tight tracking-tight">
            {title}
          </h1>
        </div>
        {showUtilities && <WorkspaceUtilityActions />}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}

export function EmptyState({
  title,
  action,
  illustration = "generic",
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  illustration?: IllustrationKind;
}) {
  return (
    <div className="shop-card flex flex-col items-center justify-center px-6 py-14 text-center">
      <EmptyIllustration kind={illustration} />
      <h3 className="mt-4 font-display text-xl font-extrabold md:text-2xl">{title}</h3>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
