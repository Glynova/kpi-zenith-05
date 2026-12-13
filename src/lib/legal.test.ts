import { describe, expect, it } from "vitest";

import {
  LEGAL_ADDRESS,
  LEGAL_ENTITY_NAME,
  LEGAL_PARENT_ENTITY,
  LEGAL_VENUE,
  SUPPORT_EMAIL,
  SUPPORT_FACEBOOK_URL,
  SUPPORT_INSTAGRAM_URL,
} from "./legal";

describe("legal operator defaults", () => {
  it("exposes Daraven under Glynova Website Application Services with the Davao City contact details", () => {
    expect(LEGAL_ENTITY_NAME).toBe("Daraven");
    expect(LEGAL_PARENT_ENTITY).toBe("Glynova Website Application Services");
    expect(LEGAL_ADDRESS).toBe("Km.6 Orchids Street Buhangin Davao City, Philippines 8000");
    expect(LEGAL_VENUE).toBe("Davao City");
    expect(SUPPORT_EMAIL).toBe("support@daraven.com");
    expect(SUPPORT_FACEBOOK_URL).toBe("https://www.facebook.com/daraven.erp");
    expect(SUPPORT_INSTAGRAM_URL).toBe("https://www.instagram.com/daravenerp/");
  });
});
