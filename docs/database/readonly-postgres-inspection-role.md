# Restricted PostgreSQL Inspection Role — Permission Requirements

## Status and scope

This is a planning document, not a role-creation or privilege-change procedure.
It contains no executable `CREATE ROLE`, `GRANT`, or `REVOKE` statements.
Permissions described below are requirements to verify with the database owner;
they are not assumptions about the hosted database's defaults.

The reviewed artifacts are
[readonly-postgres-preflight.sql](./readonly-postgres-preflight.sql) and
[readonly-postgres-preflight-runbook.md](./readonly-postgres-preflight-runbook.md).
The runbook requires a dedicated restricted direct login, a verified
read-only transaction, evidence preservation, and separate approved sources
for evidence not covered by the four queries.

## Four-query permission requirements

The four statements read PostgreSQL catalogs and call PostgreSQL catalog or
privilege-inquiry functions. They do not select application table rows. A
restricted login needs enough visibility to read the referenced catalog
metadata and execute the built-in inquiry/decompilation functions used by the
statements. It does **not** need application-table `SELECT` to run these
queries.

| Query                                                   | Catalog metadata read by the query                                                                                             | Built-in inquiry functions used                                                                                                               | Application-data access required                                                                                                                                      |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — Effective login, role, and privilege verification   | `pg_class`, `pg_namespace`, `pg_attribute`, `pg_type`, `pg_extension`, `pg_proc`, `pg_database`, `pg_roles`, `pg_auth_members` | Database, schema, table, column, and sequence privilege checks; role-membership checks; session/current database information; JSON conversion | None                                                                                                                                                                  |
| 2 — Role memberships and membership options             | The Query 1 catalogs plus role membership and application-object owner metadata                                                | Role-membership and effective schema, table, column, and sequence privilege checks; JSON conversion and aggregation                           | None                                                                                                                                                                  |
| 3 — Column-level privileges                             | `pg_class`, `pg_namespace`, `pg_attribute`                                                                                     | Table and column privilege checks                                                                                                             | None                                                                                                                                                                  |
| 4 — SECURITY DEFINER owner capabilities and definitions | The preceding object and role catalogs plus `pg_language` and the metadata needed to resolve owners and routines               | Role, schema, function, relation, column, and sequence privilege checks; function identity/definition decompilation; JSON and array helpers   | None to execute the query. The query's result filter is separately limited to routines this login can execute and whose schemas it can use; see the limitation below. |

### PostgreSQL version compatibility

The artifact requires PostgreSQL 11 or later: Queries 1, 2, and 4 reference
`pg_proc.prokind`, which is not available on older servers. Confirm the target
server version before use; do not assume compatibility from a Supabase product
or project label. Before PostgreSQL 16, membership option fields are not
stored per grant edge; Query 2 reports them as unavailable rather than
disabled. PostgreSQL 16 and later expose those per-edge fields, but complete
catalog visibility and the effective role paths still require owner review.

These are the catalogs referenced by the artifact, not a promise that every
hosted PostgreSQL configuration exposes them to this login. The owner must
confirm actual visibility for the target database. `pg_catalog` schema usage
and execution of the required built-in functions are needed if not already
available. Do not solve missing visibility by granting broad application-data
access or a predefined broad-access role.

### Effective application SELECT verification

Queries 1 and 2 now separately report effective table-level and column-level
application `SELECT` for the current role and each reachable role. The checks
use `has_table_privilege` and `has_column_privilege`, which account for
effective grants such as `PUBLIC`, inherited privileges, and ownership when
the relevant relation and column are visible to the query. They do not read
application rows or require the inspection login to exercise `SELECT`.

This aggregate evidence is still incomplete if catalog visibility hides
relations or columns. Before considering the identity restricted, an
administrator must independently confirm that the application-relation
catalog scope is complete and that effective `SELECT` is absent, including
through memberships and ownership. Do not grant application-table `SELECT` to
make that check easier. If the administrator cannot establish completeness and
absence, treat the role design as blocked.

The artifact's `has_*_privilege` and `pg_has_role` calls inspect effective
privileges; they do not grant those privileges and do not require the
inspection login to exercise them on application objects. Likewise,
`pg_get_functiondef` returns catalog text; it does not execute the target
function. The inspection login needs no application-function or
application-procedure `EXECUTE` privilege merely to run the four SQL
statements.

### Query 4 coverage limitation

Query 4 filters results using both effective `EXECUTE` privilege and effective
schema `USAGE` for the inspection login. Therefore, a login without those
application privileges can run Query 4 successfully but will not receive
definitions for routines it cannot call. This is a deliberate least-privilege
boundary, not evidence that no other SECURITY DEFINER routine exists.

Do not grant application `EXECUTE` or schema `USAGE` merely to make Query 4
return more rows. If complete routine-definition coverage is required, the
query or evidence source needs a separate reviewed design that can read the
catalog definitions without making the inspection identity able to invoke
application routines. That design is unresolved here.

## Candidate permission matrix

The matrix separates access needed for catalog inspection from access to
application data. Apply no changes under this plan.

| Area                              | Minimum capability to evaluate                                                                                                                                                                                                                                       | Must not be present / cautions                                                                                                                                                                                                            |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login and target database         | A dedicated direct login and the ability to connect to only the approved target database as required by the approved workflow.                                                                                                                                       | No superuser, database ownership, or membership/assumability that reaches an elevated or owner role. Verify the actual session identity; do not rely on the role name.                                                                    |
| Read-only session                 | Ability to use the approved client workflow to run a read-only transaction and roll it back.                                                                                                                                                                         | Read-only transaction mode is not proof that the role has no write privileges. Do not treat it as a substitute for privilege review.                                                                                                      |
| `pg_catalog` and role metadata    | Read visibility to only the catalog rows/views required by the four statements, including role and membership metadata. Required built-in inquiry and decompilation functions must be callable.                                                                      | Catalog visibility varies by PostgreSQL version and managed-service configuration. Do not grant broad `pg_read_all_data` or similar roles for convenience.                                                                                |
| Application schemas and relations | Catalog metadata visibility sufficient to inspect names, owners, attributes, ACL-derived privileges, types, and routine metadata. The artifact checks schema `USAGE` as a value; that check does not itself require the login to possess application-schema `USAGE`. | No application-table `SELECT`, `INSERT`, `UPDATE`, `DELETE`, or `TRUNCATE`; no schema/database `CREATE`; no object ownership; no trigger/constraint-changing capability; no sequence `USAGE` or `UPDATE` unless separately justified.     |
| Application routines              | Built-in catalog/inquiry function access only. `has_function_privilege` checks target EXECUTE status; `pg_get_functiondef` reads the definition.                                                                                                                     | No application-defined function or procedure `EXECUTE` privilege unless a specific reviewed need establishes it. Check effective privileges through direct ACLs, `PUBLIC`, inherited memberships, and other paths—not only direct grants. |
| Migration history                 | If deployed history is stored in database relations, read access limited to the exact history relation(s) and required metadata. Confirm relation names and schemas with the database owner.                                                                         | No broad `SELECT` on application schemas. Migration history may disclose object names, timestamps, hashes, or other implementation details; inspect its actual contents before sharing.                                                   |
| Future metadata evidence          | Read visibility to the specific catalogs/views needed for triggers, policies, grants, column types, constraints, indexes, and sequence definitions; use built-in catalog formatting functions where approved.                                                        | No application-row access is inherently required for these metadata categories. Do not assume the four-query artifact already collects them.                                                                                              |

The effective-privilege review must include role inheritance, direct and
transitive memberships, `PUBLIC` grants, ownership, and any settable role path.
`MEMBER`, `USAGE`, ownership, and `SET ROLE` capability are distinct facts.
Absence of a direct ACL entry does not prove absence of effective access.

Membership evidence is version-dependent. Before PostgreSQL 16, membership
options are not stored per grant edge; `rolinherit` controls automatic
inheritance, while membership itself generally permits `SET ROLE` to a
reachable role because there is no per-edge `SET` opt-out. A missing JSON
`set_option` value is therefore not evidence that role assumption is disabled.
PostgreSQL 16 and later expose per-membership
`inherit_option` and `set_option`. Query 2 now recursively reports every
visible simple membership path from the login, with grantor, admin, inherit,
and set evidence for each edge. Before PostgreSQL 16, per-edge inherit and set
options are unavailable and must not be interpreted as disabled. Catalog
visibility can still hide membership edges, so the administrator must confirm
the graph is complete and review it for inherited privileges and assumability.
Any direct or indirect path to an elevated or owner role blocks the proposed
inspection identity.

### Permissions that must be explicitly absent

The proposed identity must have none of the following, directly or through
membership, ownership, `PUBLIC`, or another effective path:

- Superuser status; database ownership; elevated role attributes such as
  `CREATEROLE`, `CREATEDB`, replication, or `BYPASSRLS`; or ability to assume
  any elevated or owner role.
- Ownership of application schemas, relations, sequences, domains, extensions,
  or routines, or membership paths that convey owner capabilities.
- Application-table `INSERT`, `UPDATE`, `DELETE`, or `TRUNCATE`; schema or
  database `CREATE`; and other DDL-capable ownership or privileges.
- Application function/procedure `EXECUTE`, except only if a separate,
  specific, reviewed requirement proves it necessary. The current artifact
  itself does not require it to execute its SQL.
- Sequence `USAGE` or `UPDATE`, trigger-creation privilege, or other
  application-object privileges that are not needed for catalog inspection.
- Application-table `SELECT` or other access to customer, business, or
  financial transaction rows.

Database `TEMP` is not needed by these four statements and should not be
available for a strict no-object-creation inspection identity. Query 1 reports
database `CREATE` and `TEMP`, but the operator must verify the effective
privilege set more broadly than those two booleans. A read-only transaction,
RLS policy, role name such as `readonly`, or configured default privileges do
not by themselves establish these absences. Default privileges do not describe
all existing grants, inherited access, ownership, or `PUBLIC` privileges.

## Future evidence categories

Metadata-only access can often collect the following without granting
application-table `SELECT`, but the exact catalog/view permissions and
visibility must be confirmed on the target server:

| Evidence                           | Likely metadata source category                                                                                 |              Application-table `SELECT` needed? | Limitation                                                                                                                                        |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Supabase migration history         | The actual configured Supabase migration-history relation/source                                                | No, if access is limited to that history source | Confirm the deployed source name and whether its rows contain only history metadata.                                                              |
| Drizzle migration history          | The actual configured Drizzle history relation/source; repository journal and files are separate local evidence | No, if access is limited to that history source | The local journal does not prove which migrations were applied; confirm configured table/schema and deployed state.                               |
| Function definitions and ownership | `pg_proc`, `pg_namespace`, `pg_roles`, `pg_language`, plus approved built-in decompilation functions            |                                              No | The current Query 4 filters to routines callable by this login. Definitions may reveal sensitive literals and do not establish transitive safety. |
| Triggers and attachments           | `pg_trigger`, `pg_class`, `pg_namespace`, and referenced routine metadata                                       |                                              No | Trigger metadata and definitions may reveal application behavior. The four queries do not inspect them.                                           |
| RLS policies and table grants      | `pg_policy`, relation/attribute catalogs, ACL metadata, and privilege-inquiry functions                         |                                              No | Catalog visibility and effective grants must be verified; policy text does not prove runtime RLS behavior.                                        |
| Monetary and quantity columns      | `pg_attribute`, `pg_type`, `pg_namespace`, and approved type-formatting metadata                                |                                              No | This is schema metadata; do not select sample business rows to infer types or scale.                                                              |
| Constraints and indexes            | `pg_constraint`, `pg_index`, `pg_class`, `pg_namespace`, and approved definition helpers                        |                                              No | The preflight does not enumerate these objects.                                                                                                   |
| Sequence definitions and ownership | `pg_class`, `pg_sequence`, `pg_depend`, `pg_namespace`, `pg_roles`, and ACL metadata                            |                                              No | Catalog inspection does not require sequence `USAGE` or `UPDATE`; the preflight only summarizes selected effective sequence privileges.           |

Migration-history inspection can avoid unrelated business data if the owner
confirms the exact history relations and provides visibility only to those
records. Do not assume history is isolated or harmless: inspect what fields it
contains and handle migration text or implementation metadata as restricted
output. Repository migration files can be reviewed locally; they are not proof
of deployed migration state.

For every supplemental category, retain the named read-only source, target
database identity, inspection timestamp, output reference, visibility limits,
and an explicit status of complete, incomplete, unavailable, or inconclusive.
Do not treat an empty result or missing row as complete evidence when catalog
visibility or source coverage is uncertain.

## Catalog visibility and Supabase-specific questions

PostgreSQL catalog access is separate from application-table access. A role may
be able to read catalog metadata without being allowed to read any business
rows. Conversely, catalog views or membership rows may be hidden or restricted
by server version, grants, or managed-platform policy. Permission errors and
missing catalog rows must be recorded as incomplete or inconclusive—not
interpreted as proof that an object, role, or grant does not exist.

The database owner must confirm for the target Supabase project:

- Whether a dedicated restricted direct login is supported through the
  approved access workflow and what identity the chosen client actually uses.
- Whether SQL Editor or another interface executes as that restricted login;
  never assume its execution identity or privilege boundary.
- The exact distinction between the direct PostgreSQL login and Supabase API
  roles such as `anon`, `authenticated`, and `service_role`, as well as any
  project administrative roles. Record actual `session_user` and
  `current_user`; do not infer them from an API key, JWT role, dashboard
  account, or role name. Supabase's `service_role` commonly has RLS-bypass
  capability, but its actual database attributes and the SQL Editor's identity
  must be confirmed for this project.
- Which `pg_catalog` views/catalogs, membership rows, and function definitions
  that login can see.
- The actual deployed migration-history sources for both migration systems,
  and whether metadata-only access can be limited to those sources.
- The deployed PostgreSQL version and whether optional membership fields are
  available. The artifact must be compatible with the actual version.
- Whether existing grants, `PUBLIC`, default privileges, and role memberships
  already give the proposed login prohibited effective access.

No Supabase-specific permission guarantee is made here. `service_role` is
prohibited; it must not be used as an inspection identity.

## Database-owner verification checklist

- [ ] Confirm the proposed identity is a dedicated direct login for the
      intended database and is not `postgres`, a superuser, database owner, or
      `service_role`.
- [ ] Verify `session_user` and `current_user` will match and confirm how the
      client establishes and reports a read-only transaction.
- [ ] Review role attributes, direct/transitive memberships, `INHERIT` and
      `SET` options where available, ownership, and every edge/path to elevated
      roles. For pre-16 servers, do not interpret missing per-edge option fields as
      disabled role assumption.
- [ ] Review the new effective table- and column-level `SELECT` results in
      Queries 1 and 2. Independently confirm the catalog scope is complete and
      effective application `SELECT` is absent across all relevant relations,
      accounting for `PUBLIC`, inherited privileges, and ownership.
- [ ] Verify that no effective application DML, DDL, ownership, sequence
      mutation, trigger creation, application routine execution, or application
      table `SELECT` is available, including through `PUBLIC` or inherited roles.
- [ ] Confirm exact catalog visibility required by each of the four queries
      without adding broad data-access roles.
- [ ] Confirm that running the SQL requires only approved PostgreSQL
      catalog/inquiry functions and does not invoke application-defined routines.
- [ ] Decide whether Query 4's callable-routine filter is acceptable. If
      complete SECURITY DEFINER definition coverage is required, do not solve the
      gap by granting application `EXECUTE`; require a separately reviewed query or
      evidence method.
- [ ] Identify the configured migration-history sources for Supabase and
      Drizzle and confirm whether each can be inspected without access to unrelated
      application rows.
- [ ] For every required evidence category, record the actual approved source
      (or mark it unavailable), database identity, timestamp, visibility
      limitations, and whether collection is complete, unavailable, or
      inconclusive. A category without a named source is not collected evidence.
- [ ] Record the server version, managed-platform visibility limitations, and
      any evidence categories that remain inaccessible.
- [ ] Confirm how sensitive function definitions and migration metadata will
      be secured and redacted.

## Unresolved design questions

Do not finalize a role design until the database owner answers:

1. What PostgreSQL version and Supabase execution workflow apply to the target?
2. Which catalog objects and membership rows are visible to a restricted
   direct login without broad grants?
3. What are the actual configured and deployed history sources for both
   Supabase and Drizzle?
4. Can the inspection identity access metadata-only history without exposing
   unrelated application data?
5. Is Query 4's restriction to routines already executable by the inspector
   acceptable, or is complete SECURITY DEFINER inventory required? If complete
   inventory is required, a separately reviewed read-only query design is
   needed; do not grant application execution rights for convenience.
6. Do existing `PUBLIC`, default, inherited, or owner-derived privileges
   prevent the proposed identity from meeting the required no-data/no-write
   boundary?

Until these questions are resolved, this document is a requirements checklist,
not an approved role specification. No role creation, privilege change,
migration, or deployment is authorized.
