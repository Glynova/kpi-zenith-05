import { Link } from "@tanstack/react-router";
import { Search } from "lucide-react";

export function NotFoundView() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-[14px] border border-border bg-card p-8 text-center shadow-xs">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-[10px] bg-secondary text-primary">
          <Search className="size-6" />
        </div>
        <h1 className="font-display text-2xl font-bold text-foreground">Nothing found</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Page not found or moved. Return to your shop home.
        </p>
        <div className="mt-6">
          <Link
            to="/dashboard"
            className="inline-flex h-12 w-full items-center justify-center rounded-[10px] bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}
