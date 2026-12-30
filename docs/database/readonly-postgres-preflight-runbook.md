# Controlled Read-Only PostgreSQL Preflight Runbook

## Purpose and limits

This runbook describes how an authorized operator can collect database evidence
for review. The SQL inspection artifact is
[readonly-postgres-preflight.sql](./readonly-postgres-preflight.sql).

The broader evidence collection should cover:

- Applied migration history from both the Supabase and Drizzle migration
  systems.
- Deployed function signatures, definitions, owners, security mode, and
  privileges.
- Trigger definitions and the tables to which they are attached.
- RLS enablement, policies, and table grants.
- Monetary and quantity column types, precision, and scale.
- Constraints, indexes, and sequence definitions and ownership.
- Role relationships and relevant ownership and effective privileges.

**The four-query SQL artifact does not collect every category above.** It
screens the current login's role and selected privileges, checks effective
table- and column-level application `SELECT` for the login and reachable
roles, recursively reports visible membership paths and their edge options,
checks selected column-level write privileges, and returns definitions and
owner capabilities for SECURITY DEFINER functions, procedures, and window
functions callable by the current role. These results remain subject to
catalog visibility. It summarizes some sequence privileges but does not
inventory sequence definitions. It does not query migration history, trigger
attachments, RLS policies, complete table grants, monetary or quantity column
definitions, constraints, or indexes. Collect those items only from
separately reviewed, approved, read-only evidence sources. Do not add
unreviewed SQL to this artifact.

### Query structure and outputs

Each artifact query is a standalone `WITH ... SELECT` statement; Query 2 uses
`WITH RECURSIVE` to report visible membership paths. The artifact contains
four inspection statements only. Query 1 returns a login/role/privilege
summary, including effective application `SELECT`. Query 2 returns reachable
role details and may return multiple rows per role for distinct membership
paths or direct grants; a null path for a role reported as a member is
inconclusive. Query 3 reports selected table- and column-level
`INSERT`/`UPDATE`/`REFERENCES` privileges. Query 4 returns callable SECURITY
DEFINER routine details, owner relationships, and definitions as data; it
does not execute those definitions.

The artifact requires PostgreSQL 11 or later because Queries 1, 2, and 4
reference `pg_proc.prokind`. PostgreSQL versions before 16 do not expose
per-membership `inherit_option` or `set_option`; the JSON-derived fields are
then unavailable, not disabled. Record and confirm the server version before
inspection. Stop if the version is below 11 or the query's required catalog
fields are incompatible.

This is evidence collection, not a complete security audit. Catalog results do
not prove runtime behavior, RLS enforcement, function safety, or the safety of
transitive calls. A missing row is not proof that an object is absent when
catalog visibility is restricted.

## Operator prerequisites

- The database owner or an authorized administrator must independently provide
  a dedicated, restricted inspection login.
- Do not create a role or grant privileges as part of this procedure.
- Do not use `postgres`, a superuser account, a database-owner account,
  `service_role`, or any login that can assume an elevated role.
- Do not use `SET ROLE` to work around an unsuitable login.
- Use only the organization's approved database client and access workflow.
  This runbook does not provide connection details or guarantee that any
  particular Supabase permission enables the required catalog visibility.

The login must have only the minimum existing access needed to inspect the
relevant catalogs and approved migration-history sources. If it cannot read
required metadata, stop; do not request or apply grants under this runbook.

## Mandatory session checks

Establish an authorized read-only transaction using the approved client
workflow **before** running the artifact. The SQL file does not start or enforce
such a transaction. If the interface cannot keep the statements in a
read-only transaction, stop.

Run Query 1 first and verify:

- `login_role` and `effective_role` identify the expected login, and
  `login_matches_effective_role` is true (`session_user = current_user`).
- `transaction_read_only` is `on`.
- The role is not a superuser, database owner, or otherwise elevated. Review
  role attributes, database ownership, schema/relation ownership, and
  effective privileges.
- `has_effective_application_select_privilege` is false. If it is true, stop:
  the login has effective table- or column-level `SELECT` on at least one
  visible application relation.

Then run Query 2 and review every reported visible membership path, including
the grantor and admin/`SET`/`INHERIT` evidence for each edge when exposed by the
server version. The query's `MEMBER` result is not proof of `SET ROLE`
capability. Before PostgreSQL 16, per-edge `SET`/`INHERIT` options are not
available; treat that evidence as unavailable rather than disabled. The
operator must independently establish that catalog visibility is sufficient
and no path permits assuming an elevated role. If any row reports
`reachable_role_has_effective_application_select_privilege` as true, treat the
role as potentially exposing application data and stop. If paths are ambiguous,
edges are missing, the server version is unknown, or the restriction cannot be
confirmed without attempting `SET ROLE`, stop and treat it as unverified.
Before PostgreSQL 16, review membership using that version's semantics rather
than treating absent per-edge options as a denial. On PostgreSQL 16 or later,
missing per-edge option evidence is inconclusive. Never test role assumption by
switching roles.

Any failed identity or privilege check, unexpected ownership, elevated
attribute, ambiguous role path, or permission error makes the relevant
evidence incomplete or inconclusive. Do not proceed on the assumption that a
login is read-only merely because of its name or because one check passed.

## Execution procedure

1. Obtain the restricted direct login and target-database identity through the
   approved administrator workflow. Do not put credentials, connection strings,
   tokens, or customer data in this runbook or in shared notes.
2. Record the inspection date/time, database identity, and PostgreSQL server
   version. The four-query artifact does not return the server version; obtain
   it from approved client metadata or a separately approved read-only source.
3. Begin a read-only transaction using the approved client workflow. If the
   client auto-commits each statement or cannot confirm read-only mode, stop.
4. Run the four statements in
   [readonly-postgres-preflight.sql](./readonly-postgres-preflight.sql)
   individually, in order. Preserve each query's complete output and label it
   with its query number, execution time, and target database. Do not combine
   them with other SQL.
5. After Query 1 and Query 2, apply the mandatory checks above. Stop immediately
   if identity, read-only state, role restrictions, or catalog access fail.
6. Preserve Query 3's column-level results and Query 4's function definitions
   as restricted evidence. Never execute a returned definition.
7. Collect the additional evidence checklist below only from separately
   reviewed, approved read-only sources. If no approved source or query exists,
   record the item as unavailable; do not improvise SQL.
8. Roll back the read-only transaction after inspection. Securely retain
   original results with access limited to authorized reviewers. Redact
   function-body literals and other sensitive output in any copy shared for
   review; do not share unredacted definitions in public or unapproved channels.

## Evidence and review checklist

- [ ] **Migration history:** Record the deployed history for both migration
      systems and compare it with the repository's expected streams:
      [Drizzle migrations](../../drizzle/migrations/),
      [Drizzle journal](../../drizzle/migrations/meta/_journal.json), and
      [Supabase migrations](../../supabase/migrations/). The local Drizzle journal
      and migration files describe repository state; they do not prove deployment.
      Confirm the actual applied history from an approved read-only source for each
      system. Do not assume pending files were applied.
- [ ] **Functions and procedures:** Preserve actual deployed signatures,
      definitions, owners, security mode, language, function configuration, and
      effective privileges. Query 4 returns only qualifying SECURITY DEFINER
      routines visible and callable by this login; it is not an inventory of every
      deployed routine. Review search-path settings, dynamic SQL, external
      implementations, and transitive calls manually.
- [ ] **Triggers:** Collect deployed trigger definitions, enabled state, and
      attached tables from an approved source. The four queries do not inspect
      triggers.
- [ ] **RLS policies and grants:** Collect table RLS state, policies, and the
      required table-level grants separately. Queries 1–3 are selected privilege
      screens, not a complete ACL or RLS-policy listing. Do not infer runtime RLS
      behavior from them.
- [ ] **Monetary and quantity columns:** Record deployed data types, precision,
      and scale from an approved metadata source. The artifact does not inspect
      column types.
- [ ] **Constraints and indexes:** Collect deployed definitions and
      table/relation associations from an approved source. The artifact does not
      inspect constraints or indexes.
- [ ] **Sequences:** Record deployed sequence identities and definitions, as
      well as ownership and grants. The artifact reports selected sequence
      ownership and effective privilege summaries, not a complete sequence
      inventory.
- [ ] **Roles and ownership:** Preserve Queries 1–4, including role attributes,
      memberships, available inherited privileges, direct ownership, all visible
      membership paths, and per-edge options when exposed. Keep membership,
      ownership, effective privileges, and role-assumption evidence distinct.
- [ ] **Evidence provenance:** For every category, record the actual approved
      source (or mark it unavailable), target database identity, inspection
      timestamp, visibility limitations, output reference, and completeness
      status. An unnamed source or a source with unverified coverage is not
      complete evidence.
- [ ] **Effective application SELECT:** Review the separate table-level and
      column-level results in Queries 1 and 2. Confirm that the visible relation
      and column scope is complete; missing catalog rows make the result
      inconclusive, not proof of absent access.
- [ ] **Version and visibility:** Record the PostgreSQL version, any
      permission errors, inaccessible catalogs, and other visibility limitations.
      Missing rows under restricted visibility do not prove that the corresponding
      roles or objects do not exist.
- [ ] **Confidentiality:** Restrict access to raw outputs, especially complete
      function definitions. Document redactions made to copies shared for review.

## Stop conditions

Stop and report the issue without continuing if:

- The login is elevated, is an owner, or can assume an elevated role.
- `session_user` and `current_user` do not match the intended direct login.
- The transaction is not confirmed read-only.
- Any statement or requested action goes beyond read-only inspection.
- Catalog or migration-history permissions are insufficient, or results appear
  incomplete.
- The server version is incompatible with the artifact or required metadata
  fields cannot be verified.
- Sensitive output cannot be securely retained and redacted.

Record the affected query or evidence category and mark it incomplete or
inconclusive. Do not fix the issue by changing roles, grants, database
configuration, or migrations under this runbook.

## Approval boundary

Collecting read-only evidence does not authorize database changes. The evidence
must be reviewed before a canonical migration plan is written. Applying any
migration requires separate explicit approval. This runbook authorizes no
production deployment, live payment change, privilege change, or schema
change.
