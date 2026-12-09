# Lovable Cloud Database Inspection Feasibility

## Assessment scope

This assessment considers the repository and publicly available official
Lovable documentation. No project dashboard, database, SQL editor, credentials,
or account-specific access was inspected. Accordingly, documented product
features are not proof that this project's plan, workspace, or project exposes
them, nor that they provide complete or read-only evidence.

The current hosting constraint is that Daraven uses Lovable Cloud's built-in
backend, not a Supabase project owned by the developer. Under the current
arrangement, ordinary direct PostgreSQL access, personal Supabase SQL Editor
access, and a developer-created restricted PostgreSQL login are unavailable
unless Lovable explicitly provides an alternative. This is the stated project
constraint, not an account-level capability verified for this review.

## What official documentation establishes

- Lovable documents a managed **Database** view with a table list, record
  browsing, RLS policy access, and a built-in SQL editor. The SQL editor runs
  queries against the project database. The documentation warns that SQL
  editor changes affect the live database, are not saved as migration files,
  and that destructive statements require confirmation. It does not document
  a read-only transaction mode or guarantee the SQL editor's database
  identity. Therefore it is not automatically equivalent to the restricted
  direct login required by the existing preflight runbook.
- The **Policies** view is documented as read-only and shows policy names,
  commands, applicable roles, rule expressions, RLS status, and policy counts.
  Lovable explicitly cautions that this view does not show the permissions
  beneath the policies and is not a full access report.
- Lovable documents that structural changes are recorded in project code under
  `drizzle/migrations/` for the newer workflow or `supabase/migrations/` for
  some older projects, and that applied migrations are also recorded in the
  database. SQL editor changes are not recorded in that migration history.
  The documentation does not establish a managed UI report of the complete
  applied migration ledger.
- Lovable documents security checks and conversational security reviews that
  can examine database access, roles, and function behavior. The checks are
  described as limited and not a complete security audit; no complete catalog
  export or role-identity guarantee is documented.
- Lovable documents daily database backups and full database exports. An export
  includes structure and data, including user accounts and password hashes;
  it excludes edge-function code, secrets, sign-in settings, and API keys. It
  is therefore not a least-data metadata inspection method.
- The built-in backend documentation says a direct database connection is not
  provided for loading a user's own dump. This is narrower than a statement
  that no direct connection can ever be offered; any alternative must be
  confirmed by Lovable for this project. The documented Supabase dashboard
  workflow applies to a Supabase project the user owns and connects, which is
  not this project's stated arrangement.

## Evidence availability matrix

Classifications refer to a documented way to obtain the exact evidence, not
merely the existence of a generic SQL editor or an application feature. “Not
available through current documented access” means no supported, verified
read-only route is established for this project; it is not a claim that Lovable
could never provide one.

| Evidence                                                                                         | Classification                                      | Documented basis and limitation                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Table inventory and basic table/column browsing                                                  | **Available through a documented managed workflow** | The Database view lists tables and lets an editor browse records and choose displayed columns. It does not document a complete schema-definition export.                                                                                                                                                      |
| Exact column types, numeric precision, and scale                                                 | **Potentially available but unverified**            | The SQL editor can run database queries, but documentation does not promise a type/precision report or metadata visibility. The table view's column chooser is not a substitute for type metadata.                                                                                                            |
| Repository migration files and Drizzle journal                                                   | **Available through a documented managed workflow** | Lovable documents migration files in project code and Git sync. These files show repository intent, not what is deployed.                                                                                                                                                                                     |
| Actual applied migration history, including both migration systems                               | **Potentially available but unverified**            | Lovable documents a database record of applied migrations, but no complete applied-history screen or report is documented. The repository's Drizzle and Supabase files do not prove applied state; SQL-editor identity and catalog visibility are unverified.                                                 |
| Database function/RPC signatures, definitions, owners, and security settings                     | **Potentially available but unverified**            | Lovable's access-review workflow says it can review database functions, and the SQL editor can run queries. A complete raw definition/owner inventory and safe visibility are not guaranteed. Edge Functions are separate from PostgreSQL routines.                                                           |
| Trigger definitions and table attachments                                                        | **Potentially available but unverified**            | No dedicated trigger inventory is documented. A metadata query may be possible in the SQL editor, but query access, completeness, and read-only execution have not been verified.                                                                                                                             |
| RLS policy names, commands, roles, expressions, and enabled status                               | **Available through a documented managed workflow** | The read-only Policies view documents these fields. It is not a complete grants/effective-privileges report and does not prove runtime RLS behavior.                                                                                                                                                          |
| Grants, role relationships, and effective privileges                                             | **Potentially available but unverified**            | Lovable documents a conversational access review of database roles and permissions, and provides a SQL editor. The Policies view alone omits underlying permissions; complete role paths, execution identity, catalog visibility, and output completeness are not guaranteed.                                 |
| Constraints and indexes                                                                          | **Potentially available but unverified**            | The SQL editor is a general query interface, and database optimization may inspect indexes. No complete constraints/indexes inventory or safe read-only export is documented.                                                                                                                                 |
| Sequence definitions, ownership, and grants                                                      | **Potentially available but unverified**            | No dedicated inventory is documented; completeness and catalog visibility through the SQL editor or conversational review are unverified.                                                                                                                                                                     |
| A verified restricted direct PostgreSQL login and read-only session for the four-query preflight | **Not available through current documented access** | The project constraint says this is unavailable unless Lovable provides an alternative. Public documentation does not establish a developer-created restricted login or guarantee that the managed SQL editor uses one or enforces a read-only transaction. Ask Lovable to confirm any supported alternative. |
| Personal Supabase SQL Editor for this built-in backend                                           | **Not available through current documented access** | The personal Supabase dashboard workflow is for a Supabase project the user owns and connects. Lovable's built-in backend is managed separately. The Lovable-managed SQL editor is a distinct interface and is not proof of personal Supabase access.                                                         |

No evidence category is marked unavailable merely because no dedicated visual
page was found: the managed SQL editor and conversational review are documented
possibilities, but their exact outputs and privilege boundaries remain
unverified. In contrast, the restricted direct-login workflow required by the
preflight has no currently documented, verified path for this project.

## Repository evidence and gaps

The repository documents Lovable editor and Git synchronization in
[README.md](../../README.md). The preflight SQL and its associated runbook,
permission requirements, security review, and owner handoff describe a
restricted direct PostgreSQL inspection workflow; they do not document a
Lovable Cloud managed inspection procedure. The local Drizzle and Supabase
migration trees and the commerce roadmap describe local work and outstanding
hosted verification, not deployed database state.

Repository search did not find an existing documented Lovable Cloud procedure
for retrieving a complete applied migration ledger, PostgreSQL routine
definitions, triggers, grants, constraints, indexes, or numeric type metadata.
This finding is limited to repository documentation and does not imply the
product lacks a feature.

## Safe next step

Preserve the current Lovable Cloud backend and its data. Do not switch providers,
restore or migrate an export, use a service-role credential, or assume the
managed SQL editor is read-only.

1. Ask the project owner or Lovable support to confirm which managed,
   non-mutating evidence views are available for this specific project and
   whether the applied migration ledger can be obtained separately for the
   Drizzle and legacy Supabase streams.
2. Request an explicit description of the SQL editor's database identity,
   transaction behavior, catalog visibility, and whether Lovable offers a
   supported restricted read-only inspection workflow. Do not request or share
   passwords, connection strings, API keys, tokens, or service-role material.
3. Begin with documented read-only evidence that does not require querying
   business rows: the Policies view, repository migration files/journal, and
   non-secret database version metadata where available. Record the source,
   date, project/environment, fields visible, and any omissions.
4. Treat any additional SQL or conversational report as unverified until its
   exact coverage, execution identity, and non-mutating behavior are confirmed
   and separately approved. The four-query preflight must not be pasted into
   the managed SQL editor by default; its existing runbook prerequisites still
   apply.
5. Do not use a full database export for this metadata review unless separately
   justified and approved. It contains sensitive user and business data,
   including password hashes, and requires protected handling.

This is a feasibility assessment only. It authorizes no SQL execution, database
access, permission change, migration, restore, provider change, or deployment.

## Official documentation

- [Lovable built-in backend (Cloud)](https://docs.lovable.dev/features/cloud)
- [Lovable Database view and SQL editor](https://docs.lovable.dev/features/database)
- [Control access to app data and review RLS policies](https://docs.lovable.dev/features/database-access)
- [Database backups, restore, and export](https://docs.lovable.dev/features/database-backups)
- [Lovable security checks and their limitations](https://docs.lovable.dev/features/security)
- [Connect to Supabase](https://docs.lovable.dev/integrations/supabase)
