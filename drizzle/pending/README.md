# Pending Drizzle migrations (review only — NOT applied)

These files are authored for review. They are deliberately kept outside
`drizzle/migrations/` and are not in `meta/_journal.json`, so no migrator run can
apply them by accident. After approval, each file is applied in order, byte-for-byte,
through the Lovable migration tool, which assigns the next journal index (0058+).

Order: 01 → 02 → 03 → 04. Files 01–03 create the commerce schema. File 04 adds the
review-only idempotent ingest function for external orders. Rollback notes are at the
top of each file.
