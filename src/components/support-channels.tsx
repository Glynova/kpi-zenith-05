import { Mail } from "lucide-react";

import { SUPPORT_EMAIL, SUPPORT_FACEBOOK_URL, SUPPORT_INSTAGRAM_URL } from "@/lib/legal";

export function FacebookIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M13.5 21.5v-8.2h2.75l.41-3.2H13.5V8.05c0-.93.26-1.56 1.59-1.56h1.7V3.63c-.29-.04-1.3-.13-2.48-.13-2.45 0-4.13 1.5-4.13 4.24v2.36H7.4v3.2h2.78v8.2h3.32Z" />
    </svg>
  );
}

export function InstagramIcon({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.4" cy="6.6" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Shared after-sales support channel links (email, Facebook, Instagram)
 * for Daraven public landing and legal footers.
 */
export function PublicSupportLinks() {
  return (
    <div
      aria-label="After-sales support channels"
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[var(--dl-mute)] sm:gap-x-5 sm:gap-y-2"
    >
      <span className="w-full font-semibold text-[var(--dl-text)] sm:w-auto">
        After-sales support:
      </span>
      <a
        href={`mailto:${SUPPORT_EMAIL}`}
        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors hover:text-[var(--dl-text)] hover:underline sm:min-h-0 sm:py-0.5"
      >
        <Mail className="size-3.5 shrink-0 text-[var(--dl-sky)]" />
        <span>{SUPPORT_EMAIL}</span>
      </a>
      <a
        href={SUPPORT_FACEBOOK_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Daraven ERP on Facebook"
        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors hover:text-[var(--dl-text)] hover:underline sm:min-h-0 sm:py-0.5"
      >
        <FacebookIcon className="size-3.5 shrink-0 text-[var(--dl-sky)]" />
        <span>Facebook</span>
      </a>
      <a
        href={SUPPORT_INSTAGRAM_URL}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Daraven ERP on Instagram"
        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap transition-colors hover:text-[var(--dl-text)] hover:underline sm:min-h-0 sm:py-0.5"
      >
        <InstagramIcon className="size-3.5 shrink-0 text-[var(--dl-sky)]" />
        <span>Instagram</span>
      </a>
    </div>
  );
}
