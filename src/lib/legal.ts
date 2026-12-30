import { readPublicConfig } from "@/lib/env";

/** Current published versions of the legal documents. Bump when content changes materially. */
export const TERMS_VERSION = "1.1";
export const TERMS_EFFECTIVE = "December 13, 2026";
export const PRIVACY_VERSION = "1.1";
export const PRIVACY_EFFECTIVE = "December 13, 2026";

const metaEnv = (import.meta as { env?: Record<string, string | undefined> }).env;

/** Public legal operator details configurable via VITE_PUBLIC_LEGAL_* env variables. */
export const LEGAL_ENTITY_NAME = readPublicConfig(
  metaEnv?.VITE_PUBLIC_LEGAL_ENTITY_NAME,
  "Daraven",
);

export const LEGAL_PARENT_ENTITY = readPublicConfig(
  metaEnv?.VITE_PUBLIC_LEGAL_PARENT_ENTITY,
  "Glynova Website Application Services",
);

export const LEGAL_ADDRESS = readPublicConfig(
  metaEnv?.VITE_PUBLIC_LEGAL_ADDRESS,
  "Km.6 Orchids Street Buhangin Davao City, Philippines 8000",
);

export const LEGAL_VENUE = readPublicConfig(metaEnv?.VITE_PUBLIC_LEGAL_VENUE, "Davao City");

export const SUPPORT_EMAIL = readPublicConfig(
  metaEnv?.VITE_PUBLIC_SUPPORT_EMAIL,
  "support@daraven.com",
);

export const SUPPORT_FACEBOOK_URL = readPublicConfig(
  metaEnv?.VITE_PUBLIC_SUPPORT_FACEBOOK_URL,
  "https://www.facebook.com/daraven.erp",
);

export const SUPPORT_INSTAGRAM_URL = readPublicConfig(
  metaEnv?.VITE_PUBLIC_SUPPORT_INSTAGRAM_URL,
  "https://www.instagram.com/daravenerp/",
);
