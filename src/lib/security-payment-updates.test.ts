import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL(
    "../../drizzle/migrations/0060_close_selected_payment_and_trial_gaps.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("selected payment and trial database safeguards", () => {
  it("verifies settlement on payment updates, not just inserts", () => {
    expect(migration).toMatch(
      /CREATE TRIGGER guard_pos_qr_payment_trg BEFORE INSERT OR UPDATE ON public\.sale_payments/,
    );
    expect(migration).not.toContain("IF TG_OP <> 'INSERT'");
  });

  it("prevents edits that detach an existing verified payment", () => {
    for (const field of ["business_id", "sale_id", "reference", "amount", "method", "is_refund"]) {
      expect(migration).toContain(`NEW.${field} IS DISTINCT FROM OLD.${field}`);
    }
    expect(migration).toContain("RAISE EXCEPTION 'Verified QR payment details cannot be changed'");
  });
});
