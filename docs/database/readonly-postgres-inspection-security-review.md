# Independent Security Review — Restricted PostgreSQL Inspection Role

## Verdict: CONDITIONAL PASS

The static corrections now add effective application `SELECT` checks and
visible transitive membership paths, and clarify evidence provenance and
version limits. This does not approve any real inspection identity: the target
Supabase session identity, complete catalog visibility, PostgreSQL version,
and effective role graph remain unverified. Do not execute the artifact until
the database owner completes the administrator-side checklist below.

This is a static, adversarial review of the SQL artifact, runbook, and
permission-requirements document. It does not prove PostgreSQL runtime syntax,
managed-service behavior, catalog visibility, or the effective privileges of
any real login.

## Findings

| #   | Severity  | File                                                                               | Lines                     | Vulnerability                                                                                                                                                                                                                                                       | Confidence |
| --- | --------- | ---------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| 1   | 🟡 MEDIUM | [readonly-postgres-preflight.sql](./readonly-postgres-preflight.sql)               | 185-197, 512-523          | **STATICALLY REMEDIATED:** Query 1 checks table- and column-level effective application `SELECT`; Query 2 checks each reachable role. Completeness still depends on catalog visibility and the included application-relation filters.                               | 10/10      |
| 2   | 🟡 MEDIUM | [readonly-postgres-preflight.sql](./readonly-postgres-preflight.sql)               | 330-394, 455-458, 597-601 | **STATICALLY REMEDIATED:** Query 2 now recursively reports visible simple membership paths and per-edge grantor/admin/inherit/set evidence. Hidden catalog edges remain unverified, and pre-16 servers do not expose per-edge options.                              | 9/10       |
| 3   | 🟠 HIGH   | [readonly-postgres-inspection-role.md](./readonly-postgres-inspection-role.md)     | 189-203, 214-223          | **BLOCKING UNTIL CONFIRMED:** Supabase execution identity cannot be inferred from SQL Editor, an API key, or a role label. No project-specific `session_user`/`current_user` or login evidence has been provided.                                                   | 9/10       |
| 4   | 🟡 MEDIUM | [readonly-postgres-preflight.sql](./readonly-postgres-preflight.sql)               | 74, 448, 715, 1099        | **VERSION-DEPENDENT:** The artifact requires PostgreSQL 11+ because it uses `pg_proc.prokind`; before PostgreSQL 16, per-edge membership options are unavailable. The runbook and requirements now state these limits; the target version still needs confirmation. | 9/10       |
| 5   | 🟡 MEDIUM | [readonly-postgres-preflight-runbook.md](./readonly-postgres-preflight-runbook.md) | 180-183                   | **OPERATIONAL PREREQUISITE:** Provenance fields are now required, but actual deployed migration-history and supplemental evidence sources still need owner confirmation. Unknown sources must be marked unavailable, not inferred.                                  | 9/10       |

### Findings and disposition

1. **Effective application `SELECT` checks added.** Query 1 reports whether
   the current effective role has table- or column-level `SELECT` on any
   visible application relation. Query 2 reports the same for each reachable
   role. PostgreSQL privilege inquiry functions account for effective grants,
   including `PUBLIC`, inherited privileges, and ownership. These aggregate
   checks are inconclusive if catalog visibility hides relations or columns;
   the owner must verify the relation scope is complete.
2. **Visible membership paths added.** Query 2 recursively traverses
   `pg_auth_members` and returns simple role paths with the grantor and
   per-edge admin/inherit/set evidence where the server exposes those fields.
   The path is not a guarantee of effective privilege or assumability; review
   each edge according to the actual PostgreSQL version. Missing catalog rows
   remain inconclusive.
3. **Supabase session identity remains unverified.** The requirements now
   demand actual `session_user`/`current_user` evidence and distinguish
   database logins from `anon`, `authenticated`, `service_role`, and
   administrative identities. The database owner must confirm the workflow
   for the actual project before any run.

## Membership and privilege semantics

- **Direct membership** is a specific grant edge. Query 2 preserves direct
  grant details and now also reports all simple membership paths visible by
  recursively following `pg_auth_members`.
- **Transitive membership** is reflected by `pg_has_role(..., 'MEMBER')`; it is
  not proof that privileges are inherited or that a particular `SET ROLE`
  path is disabled.
- **Inherited privileges** are reflected separately by `pg_has_role(...,
'USAGE')`. They are effective access, not object ownership.
- **PostgreSQL before 16:** `pg_auth_members` has no per-edge `inherit_option`
  or `set_option`. `rolinherit` controls automatic inheritance, and membership
  generally permits assuming a reachable role. A null extracted option is
  unavailable evidence, not a deny.
- **Minimum server version:** Queries 1, 2, and 4 reference
  `pg_proc.prokind`, so this artifact requires PostgreSQL 11 or later. The
  actual target version has not been verified.
- **PostgreSQL 16 and later:** per-membership `inherit_option` and `set_option`
  are available and included in each visible path. Administrator review
  remains required because catalog visibility is not proven.
- **Ownership** is distinct from ordinary ACL grants. Object owners have
  inherent powers to alter or regrant access to owned objects. The artifact
  checks ownership and relationships for databases, schemas, relations,
  sequences, domains, extensions, and routines, but aggregate results and
  catalog visibility do not prove every owner path is absent.
- **Predefined roles** may confer broad data, server-file, server-program,
  replication, maintenance, monitoring, or other capabilities. Query 4
  contains a version-sensitive name list and role-attribute checks; that list
  is screening evidence, not a complete future-proof inventory.
- **`PUBLIC` and existing grants:** direct ACL absence is insufficient.
  Effective access can arise from `PUBLIC`, inherited role memberships,
  ownership, or preexisting grants. Default privileges affect future object
  grants and do not erase or describe existing grants.

## Query coverage and access boundary

The SQL artifact uses PostgreSQL catalog reads and built-in privilege or
definition inquiry functions. It does not select business table rows and does
not require application-table `SELECT` merely to execute its four statements.
However:

- Queries 1 and 2 now check table-level and column-level effective application
  `SELECT` for the current role and each reachable role. A false result does
  not prove absence if relevant relations or columns are hidden from the
  catalog query.
- Query 3 lists selected column-level `INSERT`, `UPDATE`, and `REFERENCES`
  privileges, not all column privileges.
- Query 4 only returns SECURITY DEFINER functions, procedures, and window
  functions callable by the current role in schemas where it has `USAGE`.
  Without those privileges, definitions may be omitted. Do not grant
  application routine `EXECUTE` or schema `USAGE` as a convenience.
- Migration history, trigger attachments, complete RLS policy/grant listings,
  monetary/quantity types, constraints, indexes, and complete sequence
  definitions require separately reviewed metadata sources. These may often
  be collected without application-row access, but actual catalog and history
  visibility must be verified.
- Function definitions and migration metadata may disclose implementation
  details or sensitive literals. Keep raw results restricted and redact copies
  before sharing.

## Required permission-requirements changes

The requirements document was updated minimally:

1. Added table- and column-level effective application `SELECT` checks to
   Queries 1 and 2; requirements and runbook now retain the independent
   administrator completeness check.
2. Added recursive visible membership-path reporting to Query 2 while
   preserving direct grant details; clarified the pre-16/16+ option limits in
   the SQL documentation, runbook, and requirements.
3. Required actual Supabase session-identity confirmation and distinguished
   database logins from API and administrative roles.
4. Required evidence source, database identity, timestamp, visibility limits,
   and completeness status for each supplemental category.

These are documentation and SQL-artifact changes only. They do not grant any
privileges or resolve target-project facts.

## Administrator-side verification checklist

The database owner or authorized administrator must verify these items using
an administrative process independent of the inspection login. This checklist
does not authorize privilege changes or prescribe executable SQL.

- [ ] Confirm the target database and PostgreSQL version.
- [ ] Identify the exact approved connection workflow and the actual database
      login it uses. Record `session_user` and `current_user`; confirm there is no
      role substitution by SQL Editor, a pooler, API identity, or other proxy.
- [ ] Distinguish the database login from Supabase API roles (`anon`,
      `authenticated`, `service_role`) and project administrative roles. Do not
      use `service_role` or an elevated account as the inspection identity.
- [ ] Enumerate direct and transitive membership edges for the inspection
      login, including relevant grantors and membership options. For versions
      before 16, treat membership as potentially settable; for 16+, inspect each
      edge's `INHERIT` and `SET` options. Do not test by switching roles.
- [ ] Trace all paths to superuser, database-owner, schema-owner,
      relation-owner, sequence-owner, domain-owner, extension-owner, routine-owner,
      `BYPASSRLS`, and predefined privileged roles. Stop if any forbidden path
      exists or cannot be ruled out.
- [ ] Verify effective application-table `SELECT` is absent across all
      applicable relations, including `PUBLIC`, inherited memberships, and
      ownership. Review the preflight's table- and column-level results, and
      independently confirm complete catalog visibility; an aggregate false result
      is inconclusive if any relevant relation or column is hidden.
- [ ] Verify effective application `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`,
      DDL, schema/database creation, sequence mutation, trigger creation, and
      application-function/procedure execution are absent, except for a separately
      reviewed and explicitly accepted requirement.
- [ ] Review existing ACLs and `PUBLIC` privileges, not only default
      privileges. Confirm default privileges do not create an unreviewed future
      access path.
- [ ] Confirm the minimum catalog visibility available to the login, and
      whether restricted visibility can hide rows or definitions.
- [ ] Identify the actual deployed migration-history sources for both
      migration systems and determine whether those sources can be read without
      unrelated application data.
- [ ] Record each evidence category's source, target identity, timestamp,
      visibility limitations, and completeness status. Mark missing or restricted
      evidence incomplete or inconclusive.
- [ ] Confirm function-definition and migration outputs can be securely
      retained and redacted. Never execute returned definitions.

## Unresolved questions

No controlled run should be considered until the owner confirms:

1. The target PostgreSQL version and the version-specific role membership
   semantics and catalog fields.
2. Whether the approved Supabase workflow can use a dedicated restricted
   direct database login, and the exact `session_user`/`current_user` values
   it produces.
3. Whether the inspection identity has any effective application `SELECT`,
   inherited/`PUBLIC` access, ownership, or route to an elevated role, based
   on complete catalog visibility and the added query results.
4. Whether catalog visibility is complete enough for role membership,
   ownership, policies, grants, and definitions.
5. The configured and deployed Supabase and Drizzle migration-history sources.
6. Whether Query 4's callable-routine filter is acceptable or complete
   SECURITY DEFINER inventory is required. If complete inventory is required,
   a separately reviewed catalog-only approach is needed; do not grant
   application `EXECUTE` for convenience.

Until these points are verified, the role remains unapproved and execution is
not authorized. Read-only evidence collection does not authorize migrations,
privilege changes, or deployment.
