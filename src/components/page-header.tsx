import type { ReactNode } from "react";

import { EmptyIllustration, type IllustrationKind } from "@/components/empty-illustration";
import { WorkspaceUtilityActions } from "@/components/workspace-header";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {description && (
            <span className="block text-[13px] font-medium text-muted-foreground">
              {description}
            </span>
          )}
          <h1 className="break-words font-display text-[26px] font-extrabold leading-tight tracking-tight sm:text-[28px]">
            {title}
          </h1>
        </div>
        <WorkspaceUtilityActions />
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}

export function EmptyState({
  title,
  description,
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
      <h3 className="mt-4 font-display text-lg font-extrabold">{title}</h3>
      {description && (
        <span className="mt-1.5 block max-w-sm text-sm text-muted-foreground">{description}</span>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
