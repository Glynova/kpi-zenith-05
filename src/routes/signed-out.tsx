import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { PrimaryButton } from "@/components/shop-ui";

export const Route = createFileRoute("/signed-out")({
  component: SignedOutPage,
});

function SignedOutPage() {
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-5 py-10 sm:px-8">
      <div className="w-full max-w-sm rounded-[28px] bg-card p-8 text-center shadow-xs ring-1 ring-border">
        <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-secondary text-primary">
          <LogOut className="size-7" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold text-foreground">You are signed out</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          See you next shift. Your shop numbers and receipts stay safely saved.
        </p>
        <div className="mt-6">
          <PrimaryButton onClick={() => navigate({ to: "/" })}>Sign back in</PrimaryButton>
        </div>
      </div>
    </div>
  );
}
