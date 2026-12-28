# Payroll Government ID Encryption & Key Rotation

Employee government IDs (`public.employee_government_ids`) and legal-entity tax IDs (`public.legal_entities.tax_id_encrypted`) are encrypted **server-side only** using **AES-256-GCM** (`src/lib/payroll-crypto.server.ts`).

## Environment Variables (Server-Only)

Never expose these with a `VITE_` prefix or commit real keys to source control.

When neither variable below is set:
1. If server-only `SUPABASE_SERVICE_ROLE_KEY` is present, the server derives a deterministic 256-bit key (`key_id = "auto-srk-v1"`) via HKDF-SHA256.
2. Otherwise, when migration `20261228000100_payroll_gov_id_db_encryption.sql` is applied, Postgres automatically generates and keeps a 256-bit key (`key_id = "db-v1"`) inside the locked `private.payroll_encryption_keys` table (never exposed to clients or Data API) and handles encrypt/decrypt inside role-checked `SECURITY DEFINER` RPCs.

Existing `auto-srk-v1` and `db-v1` rows remain decryptable seamlessly if you later configure dedicated keys below.

```bash
PAYROLL_ID_ACTIVE_KEY_ID=v1
PAYROLL_ID_ENCRYPTION_KEYS='{"v1":"<32-byte-base64-or-64-char-hex-key>"}'
```

Generate a fresh 256-bit key:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

## Security Properties

- **Algorithm:** AES-256-GCM with a random 12-byte IV per encryption and 16-byte authentication tag.
- **Packed format:** Base64 of `iv (12B) || authTag (16B) || ciphertext`.
- **Row-bound AAD:** `${businessId}|${employeeId}|${idType}` is passed as Additional Authenticated Data (`setAAD`), so moving a ciphertext to a different tenant, employee, or ID type fails decryption.
- **Versioned key ID:** Stored in `key_id` beside `ciphertext` for zero-downtime key rotation.
- **Masked UI display:** `masked_last4` stores only the last 4 alphanumeric characters (e.g., `••••5678`) so the UI never decrypts rows just to render lists.
- **Audit logging:** Triggers record explicit non-secret columns (`key_id`, `masked_last4`) only — never `ciphertext` or plaintext.

## Key Rotation Procedure (Zero Downtime)

1. Generate a new 32-byte key (e.g., for `v2`).
2. Update `PAYROLL_ID_ENCRYPTION_KEYS` to contain **both** old and new keys:
   ```json
   { "v1": "<old-key>", "v2": "<new-key>" }
   ```
3. Set `PAYROLL_ID_ACTIVE_KEY_ID=v2` and deploy.
   - New writes automatically encrypt with `v2`.
   - Existing `v1` rows continue decrypting cleanly using `key_id = 'v1'`.
4. Run a server-side batch job calling `rotateGovernmentIdCiphertext(payload, aadContext, keyRing)` for every row where `key_id != 'v2'`, updating `ciphertext` and `key_id = 'v2'`.
5. Confirm `SELECT count(*) FROM public.employee_government_ids WHERE key_id <> 'v2';` (and `legal_entities.tax_id_key_id`) returns `0`.
6. Remove `v1` from `PAYROLL_ID_ENCRYPTION_KEYS` and redeploy.

## Scope Note

Salary columns remain protected by RLS and audit logging in this refactor. Salary encryption at rest is tracked as a separate project in `roadmap.md`.
