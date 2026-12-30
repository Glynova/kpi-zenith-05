import { useNavigate } from "@tanstack/react-router";
import { Mail, Send } from "lucide-react";

import { GroupCard } from "@/components/shop-ui";
import { Button } from "@/components/ui/button";

export function GmailConnectionCard() {
  const navigate = useNavigate();

  return (
    <GroupCard className="space-y-4 p-4 sm:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Mail className="size-5" />
        </div>
        <div className="min-w-0">
          <h3 className="font-display text-sm font-bold text-foreground">Send Email via Gmail</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Receipts, invoices, quotations, statements, purchase orders, and payslips open directly
            as pre-filled drafts in Gmail—no extra Google sign-in needed.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="button" size="sm" onClick={() => navigate({ to: "/gmail" as never })}>
          <Send className="mr-1.5 size-3.5" />
          Open Send Email
        </Button>
      </div>
    </GroupCard>
  );
}
