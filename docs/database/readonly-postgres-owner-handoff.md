# Read-Only PostgreSQL Preflight — Database Owner Handoff

## Purpose and approval boundary

This handoff prepares the database owner or authorized administrator to review
the restricted-access prerequisites for the four-query artifact:
[readonly-postgres-preflight.sql](./readonly-postgres-preflight.sql).
It is not a request for credentials, a role-creation procedure, authorization
to execute SQL, or approval to apply migrations or change the database.

The artifact contains four standalone `WITH ... SELECT` inspection statements;
Query 2 uses `WITH RECURSIVE` to report visible role-membership paths. It
requires PostgreSQL 11 or later because Queries 1, 2, and 4 reference
`pg_proc.prokind`. PostgreSQL versions before 16 do not expose per-membership
`inherit_option` and `set_option`; their absence must not be interpreted as a
restriction on role assumption.

The queries report login and privilege evidence, visible role paths,
selected column privileges, and callable SECURITY DEFINER routine metadata
and definitions. The artifact does **not** collect migration history, trigger
attachments, RLS policies, complete grants, monetary or quantity columns,
constraints, indexes, or a complete sequence inventory. Those require
separately approved, read-only evidence sources. Catalog visibility may be
incomplete; missing rows or permission errors are inconclusive. Function
definitions are sensitive data, and effective `EXECUTE` does not prove that a
function or its transitive calls are safe.

Read-only evidence collection does not authorize database changes. Any
execution requires separate explicit approval after owner evidence is reviewed.
No migration application, privilege modification, production deployment, or
live payment change is authorized by this handoff.

## Owner confirmations required before any execution is considered

The owner should complete every item below using an independently approved
administrative process. A missing, ambiguous, or inconclusive result means
**STOP**.

### Target and server compatibility

- [ ] Identify the exact target environment and database using non-secret
      identifiers. Confirm whether it is development, staging, or production.
- [ ] Record the PostgreSQL server version from an approved source. Confirm it
      is PostgreSQL 11 or later and that the required catalogs and fields are
      available.
- [ ] For PostgreSQL before 16, review membership using that version's
      semantics; do not treat absent per-edge options as disabled. For PostgreSQL
      16 or later, verify per-edge `INHERIT` and `SET` evidence is visible.

### Restricted identity and effective access

- [ ] Provide or identify a dedicated, restricted direct inspection login.
      Do not use `postgres`, a superuser, a database-owner account, `service_role`,
      or a login that can assume an elevated or owner role.
- [ ] Independently verify that the approved connection workflow uses that
      login. Establish that `session_user` and `current_user` identify the expected
      login; do not infer database identity from a dashboard account, API key, JWT,
      SQL Editor label, or role name.
- [ ] Review direct and transitive memberships, grantors, membership options
      where available, role attributes, and ownership paths. Confirm there is no
      path to a superuser, database/schema/object owner, `BYPASSRLS` role, or other
      elevated role. Do not test this by switching roles.
- [ ] Independently establish that effective application-table and
      column-level `SELECT` is absent, including `PUBLIC`, inherited access, and
      ownership. Verify that effective application `INSERT`, `UPDATE`, `DELETE`,
      `TRUNCATE`, `REFERENCES`, `TRIGGER`, schema/database `CREATE`, other DDL,
      sequence `USAGE`/`UPDATE`, and application-defined function/procedure
      execution are absent unless a specific requirement has been separately
      reviewed and approved.
- [ ] Confirm the login has only the catalog visibility required for inspection
      and that this visibility is sufficient to detect relevant roles, membership
      paths, objects, owners, and privileges. A read-only transaction alone is
      **not** proof that the login lacks these permissions.
- [ ] Independently verify that the transaction can be made read-only and
      rolled back, and that the client workflow will not substitute or elevate the
      database identity.

### Evidence sources and confidentiality

- [ ] Identify the actual deployed migration-history sources for both
      Supabase and Drizzle. Confirm whether each can be inspected without access
      to unrelated business data.
- [ ] Identify the approved, read-only metadata source for each category not
      covered by the four queries: triggers, RLS and grants, monetary/quantity
      column definitions, constraints, indexes, and complete sequence inventory.
      If a source or coverage cannot be established, mark it unavailable or
      inconclusive rather than improvising a query.
- [ ] Confirm that raw outputs can be stored in an access-controlled location.
      Function definitions and migration metadata may disclose implementation
      details or sensitive literals. Redact before sharing and never execute a
      returned function definition.

## Stop / go checklist

Start at **STOP**. Do not proceed to execution consideration unless every
required confirmation above is affirmative and supported by owner evidence.

### STOP — do not execute or request elevated access

Stop if any of the following applies:

- The target database, environment, server version, or login identity is
  unknown or mismatched.
- PostgreSQL is below 11, required catalog fields are incompatible, or
  version-specific role semantics cannot be established.
- `session_user` and `current_user` do not match the intended direct login, or
  the connection workflow may substitute or elevate the identity.
- The login is elevated, an owner, `service_role`, or can assume an elevated
  role; or any relevant membership/ownership path is missing or inconclusive.
- Effective application data access or write/DDL capability is present or
  cannot be ruled out.
- Catalog visibility is insufficient to confirm the role graph, application
  object scope, or relevant privileges.
- Any required evidence source is unknown, or permission errors/incomplete
  visibility could hide relevant evidence.
- The transaction cannot be confirmed read-only and rolled back, or sensitive
  output cannot be securely handled.

Do not resolve a stop condition by using a more privileged login, granting
broader access, creating roles, changing configuration, or applying migrations
under this handoff.

### GO — owner package ready for separate review only

The owner may mark the package **READY FOR SEPARATE REVIEW** only when all
checks above are complete, no prohibited access path exists, and all evidence
limitations are explicitly recorded. This status is **not** permission to run
the four statements. Obtain separate explicit approval before any operator
executes them.

## What to return for review

Return a concise, non-secret owner evidence package containing:

1. Target environment and non-secret database identifier.
2. PostgreSQL version and compatibility confirmation.
3. The intended inspection role name and a description of the approved direct
   connection workflow. Do not include passwords, connection strings, API
   keys, tokens, or environment-variable values.
4. The independently verified expected `session_user` and `current_user`
   identity, plus confirmation that the workflow does not assume or substitute
   an elevated role.
5. A summarized role-attribute, membership-path, ownership, effective
   application-privilege, and catalog-visibility assessment. Redact role or
   object details if required by policy, but state any limitation explicitly.
6. The confirmed Supabase and Drizzle migration-history sources and the
   approved read-only sources for supplemental metadata categories.
7. Confirmation that read-only transaction and rollback behavior is supported,
   and a plan to protect and redact any function definitions or sensitive
   output if execution is separately authorized.
8. A checklist result for every item above: `confirmed`, `not confirmed`,
   `unavailable`, or `inconclusive`, with the responsible owner and date.

Do not send secrets or unredacted function definitions with the handoff. If any
item is not confirmed, the status remains **STOP**.

## Related documents

- [Operator runbook](./readonly-postgres-preflight-runbook.md)
- [Inspection-role permission requirements](./readonly-postgres-inspection-role.md)
- [Independent security review](./readonly-postgres-inspection-security-review.md)

No database connection, SQL execution, credential inspection, role or
permission change, migration, or deployment is part of this handoff.
