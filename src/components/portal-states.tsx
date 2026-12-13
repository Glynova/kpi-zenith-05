import { useNavigate } from "@tanstack/react-router";
import { ShieldAlert, type LucideIcon } from "lucide-react";
import { GroupCard, PrimaryButton } from "@/components/shop-ui";

export function PortalErrorState({
  error,
  backTo = "/dashboard",
  backLabel = "Back to workspace",
}: {
  error: unknown;
  backTo?: string;
  backLabel?: string;
}) {
  const navigate = useNavigate();
  const message = error instanceof Error ? error.message : "Could not load records.";
  const forbidden = message.toLowerCase().includes("forbidden");

  return (
    <GroupCard className="mx-auto max-w-md space-y-4 p-7 text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
        <ShieldAlert className="size-7" />
      </div>
      <div>
        <h2 className="font-display text-lg font-bold text-foreground">
          {forbidden ? "Access restricted" : "Unable to load data"}
        </h2>
        <span className="mt-1 block text-sm text-muted-foreground">
          {forbidden ? "Account lacks permission to view this portal." : message}
        </span>
      </div>
      <div className="flex justify-center">
        <PrimaryButton inline onClick={() => navigate({ to: backTo as never })}>
          {backLabel}
        </PrimaryButton>
      </div>
    </GroupCard>
  );
}

export function PortalGuidanceCard({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <GroupCard className="space-y-4 p-7 text-center">
      <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-secondary text-primary dark:text-blue-300">
        <Icon className="size-7" />
      </div>
      <div className="mx-auto max-w-sm">
        <h2 className="font-display text-lg font-bold text-foreground">{title}</h2>
        {description && (
          <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
            {description}
          </span>
        )}
      </div>
      {actionLabel && onAction && (
        <div className="flex justify-center">
          <PrimaryButton inline onClick={onAction}>
            {actionLabel}
          </PrimaryButton>
        </div>
      )}
    </GroupCard>
  );
}
