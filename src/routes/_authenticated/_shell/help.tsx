import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight, ExternalLink, HelpCircle, Mail } from "lucide-react";

import { FacebookIcon, InstagramIcon } from "@/components/support-channels";
import {
  BackHeader,
  GroupCard,
  IconTile,
  ListRow,
  PageStage,
  PrimaryButton,
  SearchField,
} from "@/components/shop-ui";
import { SUPPORT_EMAIL, SUPPORT_FACEBOOK_URL, SUPPORT_INSTAGRAM_URL } from "@/lib/legal";

export const Route = createFileRoute("/_authenticated/_shell/help")({
  component: HelpCenterPage,
});

type HelpTopic = {
  id: string;
  question: string;
  summary: string;
  steps: string[];
  actionLabel: string;
  to: string;
};

const HELP_TOPICS: HelpTopic[] = [
  {
    id: "add-item",
    question: "How do I add an item?",
    summary: "Create products with prices, stock counts, and optional barcodes in seconds.",
    steps: [
      "Open Stock and tap Add item at the top right.",
      "Enter the item name, selling price, cost price, and opening stock.",
      "Optionally scan or type a barcode and choose a category group.",
      "Tap Save item so it appears right away in Stock and Sell.",
    ],
    actionLabel: "Open Add item",
    to: "/stock/add",
  },
  {
    id: "close-day",
    question: "How do I open and close the day?",
    summary: "Keep your cash drawer accurate from opening float to Z-reading close.",
    steps: [
      "Before ringing up sales, open Sell (POS) and enter your starting drawer float in the open-register prompt.",
      "Record any cash added or taken out during the shift from the Cash drawer menu in POS or Daily close.",
      "At closing time, open Daily close, enter the counted cash, and lock your BIR Z-Reading.",
    ],
    actionLabel: "Open Sell / POS",
    to: "/pos",
  },
  {
    id: "count-stock",
    question: "My stock count is wrong — how do I fix it?",
    summary: "Use Count stock to match app stock numbers to what is physically on your shelf.",
    steps: [
      "Go to Stock and tap Count stock in the top tools bar.",
      "Count the physical quantity on your shelf for the items that are off.",
      "Enter the real number and save the count to update your ledger.",
    ],
    actionLabel: "Open Count stock",
    to: "/stock-counts",
  },
  {
    id: "refund",
    question: "How do I void or refund a sale?",
    summary: "Look up any completed receipt and issue a refund safely.",
    steps: [
      "Open Sales from Home (See all recent sales).",
      "Tap the receipt you want to refund.",
      "Choose Refund / Void and confirm to restore stock.",
    ],
    actionLabel: "View Sales",
    to: "/sales",
  },
  {
    id: "loyalty-gift-cards",
    question: "How do Loyalty Points, Gift Cards, and Promos work?",
    summary: "Reward returning shoppers and run automatic discounts at checkout.",
    steps: [
      "Configure your Peso-per-point earning rules under Loyalty & rewards.",
      "Sell prepaid cards with GC codes under Gift cards.",
      "Create percent off, Peso off, or Buy 2 Get 1 deals under Promos.",
      "At Charge in Sell, apply points, gift cards, or matching promos in one tap.",
    ],
    actionLabel: "Open Loyalty & rewards",
    to: "/loyalty",
  },
];

function HelpCenterPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);

  const activeTopic = HELP_TOPICS.find((t) => t.id === activeId) ?? null;

  if (activeTopic) {
    return (
      <PageStage size="narrow">
        <BackHeader title={activeTopic.question} onBack={() => setActiveId(null)} />

        <GroupCard className="space-y-4 p-5">
          <span className="block text-sm font-medium leading-relaxed text-muted-foreground">
            {activeTopic.summary}
          </span>
          <ol className="space-y-3">
            {activeTopic.steps.map((step, idx) => (
              <li key={idx} className="flex items-start gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary font-display text-xs font-extrabold text-primary">
                  {idx + 1}
                </span>
                <span className="block pt-0.5 text-sm font-semibold leading-snug text-foreground">
                  {step}
                </span>
              </li>
            ))}
          </ol>
        </GroupCard>

        <PrimaryButton onClick={() => navigate({ to: activeTopic.to as never })}>
          {activeTopic.actionLabel}
          <ArrowRight className="size-4" />
        </PrimaryButton>
      </PageStage>
    );
  }

  const q = search.trim().toLowerCase();
  const visible = HELP_TOPICS.filter(
    (t) =>
      !q ||
      t.question.toLowerCase().includes(q) ||
      t.summary.toLowerCase().includes(q) ||
      t.steps.some((s) => s.toLowerCase().includes(q)),
  );

  return (
    <PageStage size="balanced">
      <BackHeader title="Help and support" backTo="/more" />

      <SearchField value={search} onChange={setSearch} placeholder="Search help topics" />

      <GroupCard>
        {visible.length === 0 ? (
          <div className="p-7 text-center text-sm text-muted-foreground">
            No matching guide found for &quot;{search}&quot;.
          </div>
        ) : (
          visible.map((topic) => (
            <ListRow
              key={topic.id}
              onClick={() => setActiveId(topic.id)}
              leading={
                <IconTile tone="blue">
                  <HelpCircle className="size-5" />
                </IconTile>
              }
              title={topic.question}
              subtitle={topic.summary}
              showChevron
            />
          ))
        )}
      </GroupCard>

      <GroupCard>
        <div className="border-b border-divider/80 px-5 py-3.5">
          <h3 className="font-display text-base font-extrabold text-foreground">
            After-sales support
          </h3>
        </div>
        <a
          href={`mailto:${SUPPORT_EMAIL}`}
          className="flex items-center justify-between gap-3 border-b border-divider/80 px-5 py-3.5 transition hover:bg-muted/40"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <IconTile tone="blue">
              <Mail className="size-5" />
            </IconTile>
            <div className="min-w-0">
              <div className="font-display text-[15px] font-bold text-foreground">
                Email support
              </div>
              <div className="truncate text-xs text-muted-foreground">{SUPPORT_EMAIL}</div>
            </div>
          </div>
          <ExternalLink className="size-4 shrink-0 text-muted-foreground" />
        </a>
        <a
          href={SUPPORT_FACEBOOK_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-3 border-b border-divider/80 px-5 py-3.5 transition hover:bg-muted/40"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <IconTile tone="blue">
              <FacebookIcon className="size-5" />
            </IconTile>
            <div className="min-w-0">
              <div className="font-display text-[15px] font-bold text-foreground">Facebook</div>
              <div className="truncate text-xs text-muted-foreground">facebook.com/daraven.erp</div>
            </div>
          </div>
          <ExternalLink className="size-4 shrink-0 text-muted-foreground" />
        </a>
        <a
          href={SUPPORT_INSTAGRAM_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-3 px-5 py-3.5 transition hover:bg-muted/40"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <IconTile tone="amber">
              <InstagramIcon className="size-5" />
            </IconTile>
            <div className="min-w-0">
              <div className="font-display text-[15px] font-bold text-foreground">Instagram</div>
              <div className="truncate text-xs text-muted-foreground">@daravenerp</div>
            </div>
          </div>
          <ExternalLink className="size-4 shrink-0 text-muted-foreground" />
        </a>
      </GroupCard>

      <GroupCard className="space-y-3 p-5">
        <h3 className="font-display text-base font-extrabold text-foreground">
          Settings &amp; backup
        </h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <PrimaryButton variant="white" onClick={() => navigate({ to: "/text-size" as never })}>
            Text size &amp; Simple mode
          </PrimaryButton>
          <PrimaryButton onClick={() => navigate({ to: "/backup" as never })}>
            Back up &amp; export
          </PrimaryButton>
        </div>
      </GroupCard>
    </PageStage>
  );
}
