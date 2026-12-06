BEGIN;

-- Running upgrade 0005_family_tables_hardening -> 0006_editorial_tables_hardening

SET LOCAL lock_timeout='5s';

SET LOCAL statement_timeout='30s';

-- Payload of revision 0006. Same review model as family_tables_hardening.sql.
-- Execute atomically; no data changes, policy creation or FORCE RLS.
-- The browser never reads editorial tables directly: the FastAPI backend (table
-- owner) serves published content. Also closes the default ACL of the backend role
-- in public, so new tables, sequences and functions are no longer born exposed.
DO $editorial_hardening$
DECLARE
    target regclass;
    table_name text;
    web_role text;
    columns_sql text;
    backend_oid oid := current_user::regrole::oid;
BEGIN
    IF current_setting('server_version_num')::int < 170000 THEN
        RAISE EXCEPTION 'Hardening requires PostgreSQL 17 or newer';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') OR
       NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
        RAISE EXCEPTION 'Expected client roles missing; review target';
    END IF;
    FOREACH table_name IN ARRAY ARRAY['stories','chapters','scenes','collections','collection_stories','media_assets','scene_media'] LOOP
        target := to_regclass(format('public.%I',table_name));
        IF target IS NULL THEN RAISE EXCEPTION 'Expected editorial table missing'; END IF;
        -- Preserve the owner-based backend path; do not silently FORCE RLS.
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid=target AND relkind='r'
                       AND relowner=backend_oid AND NOT relforcerowsecurity) THEN
            RAISE EXCEPTION 'Unexpected owner, relation kind or forced RLS; review backend access';
        END IF;
        IF EXISTS (SELECT 1 FROM pg_inherits WHERE inhparent=target OR inhrelid=target) OR
           EXISTS (SELECT 1 FROM pg_policy WHERE polrelid=target) THEN
            RAISE EXCEPTION 'Unexpected inheritance or policies; review before hardening';
        END IF;
    END LOOP;
    -- An inherited/SET ROLE privileged path cannot be repaired by a table REVOKE.
    FOREACH web_role IN ARRAY ARRAY['anon','authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles r WHERE
            (r.rolsuper OR r.rolbypassrls OR r.oid=backend_oid) AND
            (pg_has_role(web_role,r.oid,'USAGE') OR pg_has_role(web_role,r.oid,'SET'))) THEN
            RAISE EXCEPTION 'Privileged client role membership; manual review required';
        END IF;
    END LOOP;

    -- Owner-executed views/RPCs may bypass base-table grants and RLS. Do not modify
    -- unknown dependencies or platform-managed functions automatically.
    IF EXISTS (
        WITH RECURSIVE deps(oid) AS (
            SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
            WHERE n.nspname='public' AND c.relname IN ('stories','chapters','scenes','collections','collection_stories','media_assets','scene_media')
            UNION SELECT rw.ev_class FROM deps JOIN pg_depend d
                ON d.refobjid=deps.oid AND d.refclassid='pg_class'::regclass
                JOIN pg_rewrite rw ON rw.oid=d.objid AND d.classid='pg_rewrite'::regclass
        )
        SELECT 1 FROM deps JOIN pg_class c ON c.oid=deps.oid
        WHERE c.relkind IN ('v','m') AND
            (has_table_privilege('anon',c.oid,'SELECT') OR has_table_privilege('authenticated',c.oid,'SELECT')
             OR has_any_column_privilege('anon',c.oid,'SELECT') OR has_any_column_privilege('authenticated',c.oid,'SELECT'))
    ) THEN RAISE EXCEPTION 'Client-readable dependent view; manual review required'; END IF;
    IF EXISTS (
        SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE p.prosecdef AND p.prokind IN ('f','p') AND n.nspname NOT LIKE 'pg_%'
        AND n.nspname NOT IN ('information_schema','auth','storage','realtime','extensions','graphql','graphql_public','vault','supabase_functions','pgsodium','pgsodium_masks','net')
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
        AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE'))
    ) THEN RAISE EXCEPTION 'Client-callable security-definer function; manual review required'; END IF;
    IF EXISTS (
        SELECT 1 FROM pg_class s JOIN pg_depend d ON d.objid=s.oid AND d.classid='pg_class'::regclass
        JOIN pg_class t ON t.oid=d.refobjid JOIN pg_namespace n ON n.oid=t.relnamespace
        WHERE s.relkind='S' AND n.nspname='public' AND t.relname IN ('stories','chapters','scenes','collections','collection_stories','media_assets','scene_media')
    ) THEN RAISE EXCEPTION 'Unexpected editorial sequence; manual review required'; END IF;

    FOREACH table_name IN ARRAY ARRAY['stories','chapters','scenes','collections','collection_stories','media_assets','scene_media'] LOOP
        target := to_regclass(format('public.%I',table_name));
        SELECT string_agg(quote_ident(attname),', ' ORDER BY attnum) INTO columns_sql
            FROM pg_attribute WHERE attrelid=target AND attnum>0 AND NOT attisdropped;
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE %s FROM PUBLIC, anon, authenticated',target);
        -- Table-level REVOKE alone leaves explicit column grants intact.
        EXECUTE format('REVOKE SELECT (%1$s), INSERT (%1$s), UPDATE (%1$s), REFERENCES (%1$s) ON TABLE %2$s FROM PUBLIC, anon, authenticated',columns_sql,target);
        EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY',target);
        FOREACH web_role IN ARRAY ARRAY['anon','authenticated'] LOOP
            IF has_table_privilege(web_role,target,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR
               has_any_column_privilege(web_role,target,'SELECT,INSERT,UPDATE,REFERENCES') THEN
                RAISE EXCEPTION 'Residual inherited client privileges; transaction must roll back';
            END IF;
        END LOOP;
    END LOOP;

    -- Objects the backend role creates in public from now on are not born exposed.
    -- Only this role and schema: supabase_admin defaults and managed schemas stay as they are.
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated';
    IF EXISTS (
        SELECT 1 FROM pg_default_acl a CROSS JOIN LATERAL aclexplode(a.defaclacl) x
        WHERE a.defaclrole=backend_oid AND a.defaclnamespace='public'::regnamespace
        AND x.grantee IN ('anon'::regrole::oid,'authenticated'::regrole::oid)
    ) THEN RAISE EXCEPTION 'Residual client default privileges; transaction must roll back'; END IF;
END;
$editorial_hardening$;;

UPDATE alembic_version SET version_num='0006_editorial_tables_hardening' WHERE alembic_version.version_num = '0005_family_tables_hardening';

COMMIT;

