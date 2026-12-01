-- DARAVEN read-only PostgreSQL preflight
--
-- Run only by an authorized operator using a verified restricted direct
-- database login. Do not use postgres, a superuser, the database owner, or
-- service_role. Confirm session_user = current_user and that the transaction
-- is read-only before inspection. Do not use SET ROLE from an elevated login.
--
-- The four statements below are SELECT-only inspection queries. Run them in a
-- read-only transaction and roll back after inspection. Do not run migrations
-- or issue DDL, DML, grants, revokes, role changes, or configuration changes.
--
-- Query 4 retrieves function definitions as catalog data; it does not execute
-- them. Secure the results and redact sensitive literals before sharing.
-- Effective EXECUTE does not prove a function or its transitive calls are safe.
-- Permission errors or incomplete catalog visibility are inconclusive.

-- ============================================================================
-- Query 1 — Effective login, role, and privilege verification
-- Inspection query; execute this SELECT independently.
-- ============================================================================
WITH application_relations AS (
  SELECT c.oid, c.relowner
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_sequences AS (
  SELECT c.oid, c.relowner
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind = 'S'
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_schemas AS (
  SELECT n.oid, n.nspowner
  FROM pg_catalog.pg_namespace AS n
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_columns AS (
  SELECT c.oid AS relation_oid, c.relowner, a.attname
  FROM application_relations AS c
  JOIN pg_catalog.pg_attribute AS a ON a.attrelid = c.oid
  WHERE a.attnum > 0
    AND NOT a.attisdropped
),
application_types AS (
  SELECT t.oid, t.typowner
  FROM pg_catalog.pg_type AS t
  JOIN pg_catalog.pg_namespace AS n ON n.oid = t.typnamespace
  WHERE t.typtype = 'd'
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_extensions AS (
  SELECT e.oid, e.extowner
  FROM pg_catalog.pg_extension AS e
  JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_functions AS (
  SELECT p.oid, p.proowner
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE p.prokind IN ('f', 'p', 'w')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
)
SELECT
  session_user AS login_role,
  current_user AS effective_role,
  (session_user = current_user) AS login_matches_effective_role,
  current_database() AS database_name,
  current_setting('transaction_read_only') AS transaction_read_only,
  effective_role_row.rolcanlogin AS role_can_login,
  effective_role_row.rolsuper AS is_superuser,
  effective_role_row.rolcreaterole AS can_create_roles,
  effective_role_row.rolcreatedb AS can_create_databases,
  effective_role_row.rolreplication AS has_replication_attribute,
  effective_role_row.rolbypassrls AS bypasses_rls,
  effective_role_row.rolinherit AS inherits_role_privileges,

  pg_catalog.has_database_privilege(
    current_user, current_database(), 'CREATE'
  ) AS can_create_in_database,
  pg_catalog.has_database_privilege(
    current_user, current_database(), 'TEMP'
  ) AS can_create_temporary_objects,

  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_database AS d
    WHERE d.datname = current_database()
      AND d.datdba = effective_role_row.oid
  ) AS directly_owns_current_database,
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_database AS d
    WHERE d.datname = current_database()
      AND d.datdba <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, d.datdba, 'MEMBER')
  ) AS membership_found_in_database_owner_role,
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_database AS d
    WHERE d.datname = current_database()
      AND d.datdba <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, d.datdba, 'USAGE')
  ) AS database_owner_role_privileges_available_via_usage,
  CASE
    WHEN EXISTS (
      SELECT 1
      FROM pg_catalog.pg_database AS d
      WHERE d.datname = current_database()
        AND d.datdba = effective_role_row.oid
    ) THEN 'direct database ownership'
    WHEN NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_database AS d
      WHERE d.datname = current_database()
        AND pg_catalog.pg_has_role(current_user, d.datdba, 'MEMBER')
    ) THEN 'no membership found'
    WHEN EXISTS (
      SELECT 1
      FROM pg_catalog.pg_database AS d
      JOIN pg_catalog.pg_auth_members AS am
        ON am.member = effective_role_row.oid
       AND am.roleid = d.datdba
      WHERE d.datname = current_database()
        AND pg_catalog.to_jsonb(am)->>'set_option' = 'true'
    ) THEN 'direct SET option reported by catalog'
    ELSE 'membership found; assumability unverified'
  END AS database_owner_role_assumability_status,

  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE pg_catalog.has_schema_privilege(current_user, s.oid, 'CREATE')
  ) AS has_effective_create_on_application_schema,
  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE pg_catalog.has_schema_privilege(current_user, s.oid, 'USAGE')
  ) AS current_role_has_effective_application_schema_usage,
  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE s.nspowner = effective_role_row.oid
  ) AS directly_owns_application_schema,
  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE s.nspowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, s.nspowner, 'MEMBER')
  ) AS membership_found_in_application_schema_owner_role,
  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE s.nspowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, s.nspowner, 'USAGE')
  ) AS schema_owner_role_privileges_available_via_usage,

  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE pg_catalog.has_table_privilege(current_user, r.oid, 'INSERT')
       OR pg_catalog.has_table_privilege(current_user, r.oid, 'UPDATE')
       OR pg_catalog.has_table_privilege(current_user, r.oid, 'DELETE')
       OR pg_catalog.has_table_privilege(current_user, r.oid, 'TRUNCATE')
       OR pg_catalog.has_table_privilege(current_user, r.oid, 'REFERENCES')
       OR pg_catalog.has_table_privilege(current_user, r.oid, 'TRIGGER')
  ) AS has_effective_application_relation_privileges,
  -- Include both relation-level and column-only SELECT grants.
  (
    EXISTS (
      SELECT 1
      FROM application_relations AS r
      WHERE pg_catalog.has_table_privilege(current_user, r.oid, 'SELECT')
    )
    OR EXISTS (
      SELECT 1
      FROM application_columns AS c
      WHERE pg_catalog.has_column_privilege(
        current_user, c.relation_oid, c.attname, 'SELECT'
      )
    )
  ) AS has_effective_application_select_privilege,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE r.relowner = effective_role_row.oid
  ) AS directly_owns_application_relation,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE r.relowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, r.relowner, 'MEMBER')
  ) AS membership_found_in_application_relation_owner_role,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE r.relowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, r.relowner, 'USAGE')
  ) AS relation_owner_role_privileges_available_via_usage,

  EXISTS (
    SELECT 1
    FROM application_columns AS c
    WHERE (
        pg_catalog.has_column_privilege(
          current_user, c.relation_oid, c.attname, 'INSERT'
        )
        AND NOT pg_catalog.has_table_privilege(
          current_user, c.relation_oid, 'INSERT'
        )
      )
      OR (
        pg_catalog.has_column_privilege(
          current_user, c.relation_oid, c.attname, 'UPDATE'
        )
        AND NOT pg_catalog.has_table_privilege(
          current_user, c.relation_oid, 'UPDATE'
        )
      )
      OR (
        pg_catalog.has_column_privilege(
          current_user, c.relation_oid, c.attname, 'REFERENCES'
        )
        AND NOT pg_catalog.has_table_privilege(
          current_user, c.relation_oid, 'REFERENCES'
        )
      )
  ) AS has_column_only_insert_update_or_references_privilege,

  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE pg_catalog.has_sequence_privilege(current_user, s.oid, 'USAGE')
       OR pg_catalog.has_sequence_privilege(current_user, s.oid, 'UPDATE')
  ) AS has_effective_application_sequence_privileges,
  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE s.relowner = effective_role_row.oid
  ) AS directly_owns_application_sequence,
  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE s.relowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, s.relowner, 'MEMBER')
  ) AS membership_found_in_application_sequence_owner_role,
  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE s.relowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, s.relowner, 'USAGE')
  ) AS sequence_owner_role_privileges_available_via_usage,

  EXISTS (
    SELECT 1
    FROM application_types AS t
    WHERE t.typowner = effective_role_row.oid
  ) AS directly_owns_application_domain,
  EXISTS (
    SELECT 1
    FROM application_types AS t
    WHERE t.typowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, t.typowner, 'MEMBER')
  ) AS membership_found_in_application_domain_owner_role,
  EXISTS (
    SELECT 1
    FROM application_types AS t
    WHERE t.typowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, t.typowner, 'USAGE')
  ) AS domain_owner_role_privileges_available_via_usage,

  EXISTS (
    SELECT 1
    FROM application_extensions AS e
    WHERE e.extowner = effective_role_row.oid
  ) AS directly_owns_application_extension,
  EXISTS (
    SELECT 1
    FROM application_extensions AS e
    WHERE e.extowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, e.extowner, 'MEMBER')
  ) AS membership_found_in_application_extension_owner_role,
  EXISTS (
    SELECT 1
    FROM application_extensions AS e
    WHERE e.extowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, e.extowner, 'USAGE')
  ) AS extension_owner_role_privileges_available_via_usage,

  EXISTS (
    SELECT 1
    FROM application_functions AS f
    WHERE f.proowner = effective_role_row.oid
  ) AS directly_owns_application_function,
  EXISTS (
    SELECT 1
    FROM application_functions AS f
    WHERE f.proowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, f.proowner, 'MEMBER')
  ) AS membership_found_in_application_function_owner_role,
  EXISTS (
    SELECT 1
    FROM application_functions AS f
    WHERE f.proowner <> effective_role_row.oid
      AND pg_catalog.pg_has_role(current_user, f.proowner, 'USAGE')
  ) AS function_owner_role_privileges_available_via_usage
FROM pg_catalog.pg_roles AS effective_role_row
WHERE effective_role_row.rolname = current_user;


-- ============================================================================
-- Query 2 — Role memberships and membership options
-- Inspection query; execute this SELECT independently.
-- ============================================================================
WITH RECURSIVE effective_role_cte AS (
  SELECT oid, rolname
  FROM pg_catalog.pg_roles
  WHERE rolname = current_user
),
membership_paths (
  reachable_role_oid,
  role_oid_path,
  role_name_path,
  edge_evidence_path
) AS (
  -- Preserve each visible simple path so every membership edge can be reviewed.
  SELECT
    member_role.oid,
    ARRAY[effective_role_cte.oid, member_role.oid]::oid[],
    ARRAY[effective_role_cte.rolname, member_role.rolname]::text[],
    ARRAY[
      'member=' || effective_role_cte.rolname
      || '; role=' || member_role.rolname
      || '; grantor=' || COALESCE(grantor_role.rolname, '<unknown>')
      || '; admin=' || direct_grant.admin_option::text
      || '; inherit=' || COALESCE(
        pg_catalog.to_jsonb(direct_grant)->>'inherit_option', 'not exposed'
      )
      || '; set=' || COALESCE(
        pg_catalog.to_jsonb(direct_grant)->>'set_option', 'not exposed'
      )
    ]::text[]
  FROM effective_role_cte
  JOIN pg_catalog.pg_auth_members AS direct_grant
    ON direct_grant.member = effective_role_cte.oid
  JOIN pg_catalog.pg_roles AS member_role
    ON member_role.oid = direct_grant.roleid
  LEFT JOIN pg_catalog.pg_roles AS grantor_role
    ON grantor_role.oid = direct_grant.grantor

  UNION ALL

  SELECT
    next_role.oid,
    membership_paths.role_oid_path || next_role.oid,
    membership_paths.role_name_path || next_role.rolname,
    membership_paths.edge_evidence_path || (
      'member=' || path_member_role.rolname
        || '; role=' || next_role.rolname
        || '; grantor=' || COALESCE(grantor_role.rolname, '<unknown>')
        || '; admin=' || next_grant.admin_option::text
        || '; inherit=' || COALESCE(
          pg_catalog.to_jsonb(next_grant)->>'inherit_option', 'not exposed'
        )
        || '; set=' || COALESCE(
          pg_catalog.to_jsonb(next_grant)->>'set_option', 'not exposed'
        )
    )::text
  FROM membership_paths
  JOIN pg_catalog.pg_auth_members AS next_grant
    ON next_grant.member = membership_paths.reachable_role_oid
  JOIN pg_catalog.pg_roles AS path_member_role
    ON path_member_role.oid = membership_paths.reachable_role_oid
  JOIN pg_catalog.pg_roles AS next_role
    ON next_role.oid = next_grant.roleid
  LEFT JOIN pg_catalog.pg_roles AS grantor_role
    ON grantor_role.oid = next_grant.grantor
  WHERE NOT next_role.oid = ANY(membership_paths.role_oid_path)
),
application_relations AS (
  SELECT c.oid, c.relowner
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_columns AS (
  SELECT c.oid AS relation_oid, a.attname
  FROM application_relations AS c
  JOIN pg_catalog.pg_attribute AS a ON a.attrelid = c.oid
  WHERE a.attnum > 0
    AND NOT a.attisdropped
),
application_schemas AS (
  SELECT n.oid, n.nspowner
  FROM pg_catalog.pg_namespace AS n
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_sequences AS (
  SELECT c.oid, c.relowner
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind = 'S'
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_types AS (
  SELECT t.oid, t.typowner
  FROM pg_catalog.pg_type AS t
  JOIN pg_catalog.pg_namespace AS n ON n.oid = t.typnamespace
  WHERE t.typtype = 'd'
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_extensions AS (
  SELECT e.oid, e.extowner
  FROM pg_catalog.pg_extension AS e
  JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_functions AS (
  SELECT p.oid, p.proowner
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE p.prokind IN ('f', 'p', 'w')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
)
SELECT
  member_role.rolname AS reachable_role,
  pg_catalog.array_to_string(membership_paths.role_name_path, ' -> ')
    AS membership_role_path,
  pg_catalog.array_to_string(membership_paths.edge_evidence_path, ' | ')
    AS membership_path_edge_options_and_grantors,
  pg_catalog.pg_has_role(current_user, member_role.oid, 'MEMBER')
    AS membership_found,
  pg_catalog.pg_has_role(current_user, member_role.oid, 'USAGE')
    AS privileges_available_via_usage,
  grantor_role.rolname AS direct_membership_grantor,
  direct_grant.admin_option AS direct_grant_admin_option,
  (pg_catalog.to_jsonb(direct_grant)->>'inherit_option')::boolean
    AS direct_grant_inherit_option_if_exposed,
  (pg_catalog.to_jsonb(direct_grant)->>'set_option')::boolean
    AS direct_grant_set_option_if_exposed,
  CASE
    WHEN direct_grant.roleid IS NULL
      THEN 'membership found; assumability unverified'
    WHEN pg_catalog.to_jsonb(direct_grant)->>'set_option' = 'true'
      THEN 'direct SET option reported by catalog'
    WHEN pg_catalog.to_jsonb(direct_grant)->>'set_option' = 'false'
      THEN 'this direct grant has SET disabled; alternate paths require review'
    ELSE 'membership found; assumability unverified'
  END AS direct_membership_assumability_status,

  member_role.rolsuper AS reachable_role_is_superuser,
  member_role.rolcreaterole AS reachable_role_can_create_roles,
  member_role.rolcreatedb AS reachable_role_can_create_databases,
  member_role.rolreplication AS reachable_role_has_replication_attribute,
  member_role.rolbypassrls AS reachable_role_bypasses_rls,
  (pg_catalog.left(member_role.rolname, 3) = 'pg_')
    AS reachable_role_has_predefined_pg_name,

  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_database AS d
    WHERE d.datname = current_database()
      AND d.datdba = member_role.oid
  ) AS reachable_role_is_database_owner,

  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE s.nspowner = member_role.oid
  ) AS reachable_role_directly_owns_application_schema,
  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE pg_catalog.has_schema_privilege(member_role.oid, s.oid, 'CREATE')
  ) AS reachable_role_has_effective_schema_create_privilege,

  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE r.relowner = member_role.oid
  ) AS reachable_role_directly_owns_application_relation,
  (
    EXISTS (
      SELECT 1
      FROM application_relations AS r
      WHERE pg_catalog.has_table_privilege(member_role.oid, r.oid, 'SELECT')
    )
    OR EXISTS (
      SELECT 1
      FROM application_columns AS c
      WHERE pg_catalog.has_column_privilege(
        member_role.oid, c.relation_oid, c.attname, 'SELECT'
      )
    )
  ) AS reachable_role_has_effective_application_select_privilege,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE pg_catalog.has_table_privilege(member_role.oid, r.oid, 'INSERT')
       OR pg_catalog.has_table_privilege(member_role.oid, r.oid, 'UPDATE')
       OR pg_catalog.has_table_privilege(member_role.oid, r.oid, 'DELETE')
       OR pg_catalog.has_table_privilege(member_role.oid, r.oid, 'TRUNCATE')
       OR pg_catalog.has_table_privilege(member_role.oid, r.oid, 'REFERENCES')
       OR pg_catalog.has_table_privilege(member_role.oid, r.oid, 'TRIGGER')
  ) AS reachable_role_has_effective_relation_privilege,
  EXISTS (
    SELECT 1
    FROM application_columns AS c
    WHERE (
        pg_catalog.has_column_privilege(
          member_role.oid, c.relation_oid, c.attname, 'INSERT'
        )
        AND NOT pg_catalog.has_table_privilege(
          member_role.oid, c.relation_oid, 'INSERT'
        )
      )
      OR (
        pg_catalog.has_column_privilege(
          member_role.oid, c.relation_oid, c.attname, 'UPDATE'
        )
        AND NOT pg_catalog.has_table_privilege(
          member_role.oid, c.relation_oid, 'UPDATE'
        )
      )
      OR (
        pg_catalog.has_column_privilege(
          member_role.oid, c.relation_oid, c.attname, 'REFERENCES'
        )
        AND NOT pg_catalog.has_table_privilege(
          member_role.oid, c.relation_oid, 'REFERENCES'
        )
      )
  ) AS reachable_role_has_column_only_privilege,

  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE s.relowner = member_role.oid
  ) AS reachable_role_directly_owns_application_sequence,
  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE pg_catalog.has_sequence_privilege(member_role.oid, s.oid, 'USAGE')
       OR pg_catalog.has_sequence_privilege(member_role.oid, s.oid, 'UPDATE')
  ) AS reachable_role_has_effective_sequence_privilege,

  EXISTS (
    SELECT 1
    FROM application_types AS t
    WHERE t.typowner = member_role.oid
  ) AS reachable_role_directly_owns_application_domain,
  EXISTS (
    SELECT 1
    FROM application_extensions AS e
    WHERE e.extowner = member_role.oid
  ) AS reachable_role_directly_owns_application_extension,
  EXISTS (
    SELECT 1
    FROM application_functions AS f
    WHERE f.proowner = member_role.oid
  ) AS reachable_role_directly_owns_application_function
FROM pg_catalog.pg_roles AS member_role
CROSS JOIN effective_role_cte
LEFT JOIN pg_catalog.pg_auth_members AS direct_grant
  ON direct_grant.member = effective_role_cte.oid
 AND direct_grant.roleid = member_role.oid
LEFT JOIN pg_catalog.pg_roles AS grantor_role
  ON grantor_role.oid = direct_grant.grantor
LEFT JOIN membership_paths
  ON membership_paths.reachable_role_oid = member_role.oid
WHERE member_role.oid <> effective_role_cte.oid
  AND pg_catalog.pg_has_role(current_user, member_role.oid, 'MEMBER')
ORDER BY member_role.rolname, membership_role_path, grantor_role.rolname;


-- ============================================================================
-- Query 3 — Column-level privileges
-- Inspection query; execute this SELECT independently.
-- ============================================================================
WITH application_relations AS (
  SELECT c.oid, n.nspname, c.relname
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
)
SELECT
  r.nspname AS table_schema,
  r.relname AS relation_name,
  a.attname AS column_name,

  pg_catalog.has_table_privilege(current_user, r.oid, 'INSERT')
    AS table_insert_privilege,
  pg_catalog.has_column_privilege(
    current_user, r.oid, a.attname, 'INSERT'
  ) AS effective_column_insert_privilege,
  (
    pg_catalog.has_column_privilege(
      current_user, r.oid, a.attname, 'INSERT'
    )
    AND NOT pg_catalog.has_table_privilege(current_user, r.oid, 'INSERT')
  ) AS column_only_insert_privilege,

  pg_catalog.has_table_privilege(current_user, r.oid, 'UPDATE')
    AS table_update_privilege,
  pg_catalog.has_column_privilege(
    current_user, r.oid, a.attname, 'UPDATE'
  ) AS effective_column_update_privilege,
  (
    pg_catalog.has_column_privilege(
      current_user, r.oid, a.attname, 'UPDATE'
    )
    AND NOT pg_catalog.has_table_privilege(current_user, r.oid, 'UPDATE')
  ) AS column_only_update_privilege,

  pg_catalog.has_table_privilege(current_user, r.oid, 'REFERENCES')
    AS table_references_privilege,
  pg_catalog.has_column_privilege(
    current_user, r.oid, a.attname, 'REFERENCES'
  ) AS effective_column_references_privilege,
  (
    pg_catalog.has_column_privilege(
      current_user, r.oid, a.attname, 'REFERENCES'
    )
    AND NOT pg_catalog.has_table_privilege(current_user, r.oid, 'REFERENCES')
  ) AS column_only_references_privilege
FROM application_relations AS r
JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid
WHERE a.attnum > 0
  AND NOT a.attisdropped
ORDER BY r.nspname, r.relname, a.attnum;


-- ============================================================================
-- Query 4 — SECURITY DEFINER owner capabilities and definitions
-- Inspection query; execute this SELECT independently.
-- Retrieved definitions are catalog data and are not executed.
-- ============================================================================
WITH application_relations AS (
  SELECT c.oid, c.relowner
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_schemas AS (
  SELECT n.oid, n.nspowner
  FROM pg_catalog.pg_namespace AS n
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_sequences AS (
  SELECT c.oid, c.relowner
  FROM pg_catalog.pg_class AS c
  JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind = 'S'
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_types AS (
  SELECT t.oid, t.typowner
  FROM pg_catalog.pg_type AS t
  JOIN pg_catalog.pg_namespace AS n ON n.oid = t.typnamespace
  WHERE t.typtype = 'd'
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_extensions AS (
  SELECT e.oid, e.extowner
  FROM pg_catalog.pg_extension AS e
  JOIN pg_catalog.pg_namespace AS n ON n.oid = e.extnamespace
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
application_functions AS (
  SELECT p.oid, p.proowner
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
  WHERE p.prokind IN ('f', 'p', 'w')
    AND n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND n.nspname NOT LIKE 'pg_toast%'
    AND n.nspname NOT LIKE 'pg_temp_%'
),
current_database_owner AS (
  SELECT d.datdba AS owner_oid
  FROM pg_catalog.pg_database AS d
  WHERE d.datname = current_database()
),
application_owner_roles AS (
  SELECT 'database'::text AS owner_kind, owner_oid
  FROM current_database_owner
  UNION
  SELECT 'schema'::text, s.nspowner
  FROM application_schemas AS s
  UNION
  SELECT 'relation'::text, r.relowner
  FROM application_relations AS r
  UNION
  SELECT 'sequence'::text, s.relowner
  FROM application_sequences AS s
  UNION
  SELECT 'domain'::text, t.typowner
  FROM application_types AS t
  UNION
  SELECT 'extension'::text, e.extowner
  FROM application_extensions AS e
  UNION
  SELECT 'function'::text, f.proowner
  FROM application_functions AS f
)
SELECT
  fn_ns.nspname AS function_schema,
  p.proname AS function_name,
  pg_catalog.pg_get_function_identity_arguments(p.oid) AS identity_arguments,
  owner_role.rolname AS owner,
  l.lanname AS language,
  p.proconfig AS full_function_configuration,
  (
    SELECT pg_catalog.split_part(config.value, '=', 2)
    FROM pg_catalog.unnest(p.proconfig) AS config(value)
    WHERE config.value LIKE 'search_path=%'
    LIMIT 1
  ) AS configured_search_path,
  pg_catalog.has_function_privilege(
    current_user, p.oid, 'EXECUTE'
  ) AS current_role_has_effective_function_execute_privilege,
  pg_catalog.has_schema_privilege(
    current_user, fn_ns.oid, 'USAGE'
  ) AS current_role_has_effective_function_schema_usage,
  (
    pg_catalog.has_function_privilege(
      current_user, p.oid, 'EXECUTE'
    )
    AND pg_catalog.has_schema_privilege(
      current_user, fn_ns.oid, 'USAGE'
    )
  ) AS callable_by_current_role,

  (
    owner_role.rolsuper
    OR owner_role.rolcreaterole
    OR owner_role.rolcreatedb
    OR owner_role.rolreplication
    OR owner_role.rolbypassrls
  ) AS owner_has_elevated_role_attribute,

  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_roles AS r
    WHERE r.oid <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, r.oid, 'MEMBER')
      AND (
        r.rolsuper
        OR r.rolcreaterole
        OR r.rolcreatedb
        OR r.rolreplication
        OR r.rolbypassrls
        OR r.rolname IN (
          'pg_checkpoint',
          'pg_create_subscription',
          'pg_database_owner',
          'pg_execute_server_program',
          'pg_maintain',
          'pg_monitor',
          'pg_read_all_data',
          'pg_read_all_settings',
          'pg_read_all_stats',
          'pg_read_server_files',
          'pg_signal_autovacuum_worker',
          'pg_signal_backend',
          'pg_stat_scan_tables',
          'pg_use_reserved_connections',
          'pg_write_all_data',
          'pg_write_server_files'
        )
      )
  ) AS owner_membership_found_in_privileged_role,

  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_database AS d
    WHERE d.datname = current_database()
      AND d.datdba = owner_role.oid
  ) AS owner_is_database_owner,
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_database AS d
    WHERE d.datname = current_database()
      AND d.datdba <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, d.datdba, 'MEMBER')
  ) AS owner_membership_found_in_database_owner_role,
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_database AS d
    WHERE d.datname = current_database()
      AND d.datdba <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, d.datdba, 'USAGE')
  ) AS database_owner_privileges_available_via_usage,

  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE pg_catalog.has_schema_privilege(owner_role.oid, s.oid, 'CREATE')
  ) AS owner_has_effective_schema_create_privilege,
  EXISTS (
    SELECT 1
    FROM application_schemas AS s
    WHERE pg_catalog.has_schema_privilege(owner_role.oid, s.oid, 'USAGE')
  ) AS owner_has_effective_application_schema_usage,

  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE r.relowner = owner_role.oid
  ) AS owner_directly_owns_application_relation,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE pg_catalog.has_table_privilege(owner_role.oid, r.oid, 'INSERT')
       OR pg_catalog.has_table_privilege(owner_role.oid, r.oid, 'UPDATE')
       OR pg_catalog.has_table_privilege(owner_role.oid, r.oid, 'DELETE')
       OR pg_catalog.has_table_privilege(owner_role.oid, r.oid, 'TRUNCATE')
  ) AS owner_has_effective_application_table_dml_privilege,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE pg_catalog.has_table_privilege(owner_role.oid, r.oid, 'TRIGGER')
  ) AS owner_has_effective_application_trigger_privilege,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    WHERE pg_catalog.has_table_privilege(owner_role.oid, r.oid, 'REFERENCES')
  ) AS owner_has_effective_application_references_privilege,

  EXISTS (
    SELECT 1
    FROM application_relations AS r
    JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid
    WHERE a.attnum > 0
      AND NOT a.attisdropped
      AND pg_catalog.has_column_privilege(
            owner_role.oid, r.oid, a.attname, 'INSERT'
          )
      AND NOT pg_catalog.has_table_privilege(
            owner_role.oid, r.oid, 'INSERT'
          )
  ) AS owner_has_column_only_insert_privilege,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid
    WHERE a.attnum > 0
      AND NOT a.attisdropped
      AND pg_catalog.has_column_privilege(
            owner_role.oid, r.oid, a.attname, 'UPDATE'
          )
      AND NOT pg_catalog.has_table_privilege(
            owner_role.oid, r.oid, 'UPDATE'
          )
  ) AS owner_has_column_only_update_privilege,
  EXISTS (
    SELECT 1
    FROM application_relations AS r
    JOIN pg_catalog.pg_attribute AS a ON a.attrelid = r.oid
    WHERE a.attnum > 0
      AND NOT a.attisdropped
      AND pg_catalog.has_column_privilege(
            owner_role.oid, r.oid, a.attname, 'REFERENCES'
          )
      AND NOT pg_catalog.has_table_privilege(
            owner_role.oid, r.oid, 'REFERENCES'
          )
  ) AS owner_has_column_only_references_privilege,

  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE s.relowner = owner_role.oid
  ) AS owner_directly_owns_application_sequence,
  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE pg_catalog.has_sequence_privilege(
      owner_role.oid, s.oid, 'USAGE'
    )
  ) AS owner_has_effective_application_sequence_usage,
  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE pg_catalog.has_sequence_privilege(
      owner_role.oid, s.oid, 'UPDATE'
    )
  ) AS owner_has_effective_application_sequence_update,
  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE s.relowner <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, s.relowner, 'MEMBER')
  ) AS membership_found_in_application_sequence_owner_role,
  EXISTS (
    SELECT 1
    FROM application_sequences AS s
    WHERE s.relowner <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, s.relowner, 'USAGE')
  ) AS sequence_owner_privileges_available_via_usage,

  EXISTS (
    SELECT 1
    FROM application_types AS t
    WHERE t.typowner = owner_role.oid
       OR pg_catalog.pg_has_role(owner_role.oid, t.typowner, 'MEMBER')
  ) AS owner_has_domain_owner_role_relationship,

  EXISTS (
    SELECT 1
    FROM application_extensions AS e
    WHERE e.extowner = owner_role.oid
  ) AS owner_directly_owns_application_extension,
  EXISTS (
    SELECT 1
    FROM application_extensions AS e
    WHERE e.extowner <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, e.extowner, 'MEMBER')
  ) AS membership_found_in_extension_owner_role,
  EXISTS (
    SELECT 1
    FROM application_extensions AS e
    WHERE e.extowner <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, e.extowner, 'USAGE')
  ) AS extension_owner_privileges_available_via_usage,

  EXISTS (
    SELECT 1
    FROM application_functions AS f
    WHERE f.oid <> p.oid
      AND f.proowner = owner_role.oid
  ) AS owner_directly_owns_other_application_function,
  EXISTS (
    SELECT 1
    FROM application_functions AS f
    WHERE f.oid <> p.oid
      AND f.proowner <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, f.proowner, 'MEMBER')
  ) AS membership_found_in_other_function_owner_role,
  EXISTS (
    SELECT 1
    FROM application_functions AS f
    WHERE f.oid <> p.oid
      AND f.proowner <> owner_role.oid
      AND pg_catalog.pg_has_role(owner_role.oid, f.proowner, 'USAGE')
  ) AS other_function_owner_privileges_available_via_usage,

  (
    SELECT count(*)
    FROM application_functions AS f
    WHERE f.oid <> p.oid
      AND pg_catalog.has_function_privilege(
        owner_role.oid, f.oid, 'EXECUTE'
      )
  ) AS owner_effective_execute_count_on_other_application_functions,

  COALESCE(
    (
      SELECT pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'owner_kind', target_owner.owner_kind,
          'owner_role', target_role.rolname,
          'function_owner_role_is_actual_object_owner',
            owner_role.oid = target_role.oid,
          'membership_found',
            CASE
              WHEN owner_role.oid = target_role.oid THEN false
              ELSE pg_catalog.pg_has_role(
                owner_role.oid, target_role.oid, 'MEMBER'
              )
            END,
          'privileges_available_via_usage',
            CASE
              WHEN owner_role.oid = target_role.oid THEN false
              ELSE pg_catalog.pg_has_role(
                owner_role.oid, target_role.oid, 'USAGE'
              )
            END,
          'direct_membership_grants',
            COALESCE(
              (
                SELECT pg_catalog.jsonb_agg(
                  pg_catalog.jsonb_build_object(
                    'grantor', grantor_role.rolname,
                    'grantor_oid', am.grantor,
                    'admin_option', am.admin_option,
                    'inherit_option_if_exposed',
                      (pg_catalog.to_jsonb(am)->>'inherit_option')::boolean,
                    'set_option_if_exposed',
                      (pg_catalog.to_jsonb(am)->>'set_option')::boolean
                  )
                  ORDER BY am.grantor
                )
                FROM pg_catalog.pg_auth_members AS am
                LEFT JOIN pg_catalog.pg_roles AS grantor_role
                  ON grantor_role.oid = am.grantor
                WHERE am.member = owner_role.oid
                  AND am.roleid = target_role.oid
              ),
              '[]'::jsonb
            ),
          'role_assumption_status',
            CASE
              WHEN owner_role.oid = target_role.oid
                THEN 'direct object-owner role identity'
              WHEN NOT pg_catalog.pg_has_role(
                owner_role.oid, target_role.oid, 'MEMBER'
              )
                THEN 'no membership found'
              WHEN EXISTS (
                SELECT 1
                FROM pg_catalog.pg_auth_members AS am
                WHERE am.member = owner_role.oid
                  AND am.roleid = target_role.oid
                  AND pg_catalog.to_jsonb(am)->>'set_option' = 'true'
              )
                THEN 'direct SET option reported by catalog'
              ELSE 'membership found; assumability unverified'
            END,
          'manual_review_required',
            CASE
              WHEN owner_role.oid = target_role.oid THEN false
              WHEN NOT pg_catalog.pg_has_role(
                owner_role.oid, target_role.oid, 'MEMBER'
              ) THEN false
              WHEN EXISTS (
                SELECT 1
                FROM pg_catalog.pg_auth_members AS am
                WHERE am.member = owner_role.oid
                  AND am.roleid = target_role.oid
                  AND pg_catalog.to_jsonb(am)->>'set_option' = 'true'
              ) THEN false
              ELSE true
            END
        )
        ORDER BY target_owner.owner_kind, target_role.rolname
      )
      FROM application_owner_roles AS target_owner
      JOIN pg_catalog.pg_roles AS target_role
        ON target_role.oid = target_owner.owner_oid
      WHERE owner_role.oid = target_role.oid
         OR pg_catalog.pg_has_role(
              owner_role.oid, target_role.oid, 'MEMBER'
            )
    ),
    '[]'::jsonb
  ) AS application_owner_role_relationships,

  true AS manual_review_required,
  'Inspect the complete definition and transitive calls; effective EXECUTE and role membership do not prove safety.'
    AS manual_review_reason,
  pg_catalog.pg_get_functiondef(p.oid) AS full_definition
FROM pg_catalog.pg_proc AS p
JOIN pg_catalog.pg_namespace AS fn_ns ON fn_ns.oid = p.pronamespace
JOIN pg_catalog.pg_roles AS owner_role ON owner_role.oid = p.proowner
JOIN pg_catalog.pg_language AS l ON l.oid = p.prolang
WHERE p.prosecdef
  AND p.prokind IN ('f', 'p', 'w')
  AND pg_catalog.has_function_privilege(current_user, p.oid, 'EXECUTE')
  AND pg_catalog.has_schema_privilege(current_user, fn_ns.oid, 'USAGE')
ORDER BY fn_ns.nspname, p.proname,
         pg_catalog.pg_get_function_identity_arguments(p.oid);

-- Operator safety notes:
-- * Use a verified restricted direct login; do not use postgres, a superuser,
--   database-owner account, or service_role.
-- * Verify session_user, current_user, role attributes, memberships, and that
--   transaction_read_only is on before inspection.
-- * MEMBER alone does not prove SET ROLE is permitted. Treat unresolved paths
--   and missing membership-option metadata as unverified.
-- * Run only these four inspection queries in a read-only transaction, then
--   roll back. Do not use migration tools or issue state-changing statements.
-- * Treat permission errors and incomplete catalog visibility as inconclusive.
-- * Secure results and redact sensitive literals in function definitions before
--   sharing. Function definitions and effective EXECUTE do not prove safety.
