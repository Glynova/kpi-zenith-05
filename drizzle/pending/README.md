# Pending Drizzle migrations (review only — NOT applied)

These files are authored for review. They are deliberately kept outside
`drizzle/migrations/` and are not in `meta/_journal.json`, so no migrator run can
apply them by accident. After approval, each file is applied in order, byte-for-byte,
through the Lovable migration tool, which assigns the next journal index (0058+).

Order: 01 → 02 → 03. Each is additive (CREATE only). Rollback notes are at the top of each file.
