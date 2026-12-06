"""Read-only, credential-free catalog audit. Run from backend; never prints rows or URLs."""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from app.core.config import Settings

PROJECT = 'ijxpesqxcscyrsnibbly'
TABLES = "('users','reading_profiles','reading_progress','favorites','alembic_version')"
QUERIES = {
    'identity': "SELECT current_database() database,current_user backend_role,current_setting('server_version') server_version,current_setting('transaction_read_only') read_only",
    'revision': 'SELECT version_num FROM public.alembic_version',
    'migration_table_access': """SELECT r.rolname,p.privilege,has_table_privilege(r.oid,'public.alembic_version',p.privilege) allowed
        FROM pg_roles r CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) p(privilege)
        WHERE r.rolname IN ('anon','authenticated',current_user) ORDER BY 1,2""",
    'content_counts': """SELECT (SELECT count(*) FROM public.stories) stories,(SELECT count(*) FROM public.chapters) chapters,
        (SELECT count(*) FROM public.scenes) scenes,(SELECT count(*) FROM public.media_assets) media_assets,
        (SELECT count(*) FROM public.scene_media) scene_media,(SELECT count(*) FROM public.collections) collections,
        (SELECT count(*) FROM public.collection_stories) collection_stories""",
    'tables': f"""SELECT n.nspname schema,c.relname name,pg_get_userbyid(c.relowner) owner,
        c.relrowsecurity rls,c.relforcerowsecurity force_rls,c.relkind
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE c.relname IN {TABLES} AND n.nspname NOT LIKE 'pg_%' ORDER BY 1,2""",
    'columns': f"""SELECT table_name,column_name,data_type,is_nullable,column_default
        FROM information_schema.columns WHERE table_schema='public' AND table_name IN {TABLES}
        ORDER BY table_name,ordinal_position""",
    'counts': "SELECT (SELECT count(*) FROM public.users) users,(SELECT count(*) FROM public.reading_profiles) reading_profiles,(SELECT count(*) FROM public.reading_progress) reading_progress,(SELECT count(*) FROM public.favorites) favorites",
    'identity_mapping': """SELECT count(*) accounts,count(*) FILTER(WHERE u.auth_provider_subject IS NOT NULL) mapped,
        count(*) FILTER(WHERE a.id IS NOT NULL) matching_auth_subject,
        count(*) FILTER(WHERE u.id::text=u.auth_provider_subject) same_application_and_auth_uuid,
        count(*) FILTER(WHERE u.role='admin') admins
        FROM public.users u LEFT JOIN auth.users a ON a.id::text=u.auth_provider_subject""",
    'roles': """SELECT rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolbypassrls
        FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role',current_user) ORDER BY rolname""",
    'memberships': """WITH RECURSIVE members AS (
        SELECT oid FROM pg_roles WHERE rolname IN ('anon','authenticated',current_user)
        UNION SELECT m.roleid FROM pg_auth_members m JOIN members ON m.member=members.oid)
        SELECT pg_get_userbyid(m.member) member,pg_get_userbyid(m.roleid) granted_role,m.admin_option,m.inherit_option,m.set_option
        FROM pg_auth_members m WHERE m.member IN (SELECT oid FROM members) ORDER BY 1,2""",
    'table_acl': f"""SELECT c.relname table_name,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END grantee,
        a.privilege_type,a.is_grantable FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
        WHERE n.nspname='public' AND c.relname IN {TABLES} ORDER BY 1,2,3""",
    'column_acl': f"""SELECT c.relname table_name,t.attname column_name,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END grantee,a.privilege_type
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute t ON t.attrelid=c.oid
        CROSS JOIN LATERAL aclexplode(t.attacl) a WHERE n.nspname='public' AND c.relname IN {TABLES} ORDER BY 1,2,3""",
    'effective_access': f"""SELECT r.rolname,c.relname table_name,p.privilege,
        has_table_privilege(r.oid,c.oid,p.privilege) allowed
        FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        CROSS JOIN (VALUES ('SELECT'),('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('REFERENCES'),('TRIGGER'),('MAINTAIN')) p(privilege)
        WHERE r.rolname IN ('anon','authenticated','service_role',current_user) AND n.nspname='public' AND c.relname IN {TABLES} ORDER BY 1,2,3""",
    'policies': f"SELECT schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname='public' AND tablename IN {TABLES}",
    'dependent_views': f"""WITH RECURSIVE deps(oid) AS (
        SELECT c.oid FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname IN {TABLES}
        UNION SELECT rw.ev_class FROM deps JOIN pg_depend d ON d.refobjid=deps.oid AND d.refclassid='pg_class'::regclass
        JOIN pg_rewrite rw ON rw.oid=d.objid AND d.classid='pg_rewrite'::regclass)
        SELECT n.nspname schema,c.relname name,c.reloptions,pg_get_userbyid(c.relowner) owner,
        has_table_privilege('anon',c.oid,'SELECT') anon_select,has_table_privilege('authenticated',c.oid,'SELECT') authenticated_select
        FROM deps JOIN pg_class c ON c.oid=deps.oid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('v','m')""",
    'functions': """SELECT n.nspname schema,p.oid::regprocedure::text signature,p.prosecdef security_definer,
        pg_get_userbyid(p.proowner) owner,has_function_privilege('anon',p.oid,'EXECUTE') anon_execute,
        has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute,
        EXISTS(SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e') extension_owned,
        p.prosrc ~* '\\m(users|reading_profiles|reading_progress|favorites)\\M' mentions_family
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname NOT IN ('pg_catalog','information_schema','auth','storage','realtime','extensions','graphql','graphql_public','vault','supabase_functions','pgsodium','pgsodium_masks','net')
        AND n.nspname NOT LIKE 'pg_%' AND p.prokind IN ('f','p') ORDER BY 1,2""",
    'function_family_references': f"""SELECT n.nspname schema,p.oid::regprocedure::text signature,p.prosecdef security_definer,
        has_function_privilege('anon',p.oid,'EXECUTE') anon_execute,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname NOT LIKE 'pg_%'
        AND p.prokind IN ('f','p') AND (p.prosrc ~* '\\m(reading_profiles|reading_progress|favorites|public[.]users)\\M'
        OR EXISTS(SELECT 1 FROM pg_depend d JOIN pg_class c ON c.oid=d.refobjid JOIN pg_namespace ns ON ns.oid=c.relnamespace
          WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.refclassid='pg_class'::regclass AND ns.nspname='public' AND c.relname IN {TABLES}))""",
    'managed_security_definer_surface': """SELECT n.nspname schema,count(*) functions,
        count(*) FILTER(WHERE has_function_privilege('anon',p.oid,'EXECUTE')) anon_callable,
        count(*) FILTER(WHERE has_function_privilege('authenticated',p.oid,'EXECUTE')) authenticated_callable
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE p.prosecdef AND n.nspname NOT LIKE 'pg_%' GROUP BY n.nspname ORDER BY n.nspname""",
    'sequences': f"""SELECT ns.nspname schema,s.relname name,t.relname table_name,s.relacl::text acl
        FROM pg_class s JOIN pg_namespace ns ON ns.oid=s.relnamespace JOIN pg_depend d ON d.objid=s.oid AND d.classid='pg_class'::regclass
        JOIN pg_class t ON t.oid=d.refobjid WHERE s.relkind='S' AND t.relname IN {TABLES}""",
    'inheritance': f"""SELECT child.oid::regclass::text child,parent.oid::regclass::text parent
        FROM pg_inherits i JOIN pg_class child ON child.oid=i.inhrelid JOIN pg_class parent ON parent.oid=i.inhparent
        WHERE child.relname IN {TABLES} OR parent.relname IN {TABLES}""",
    'schema_access': "SELECT nspname,has_schema_privilege('anon',oid,'USAGE') anon_usage,has_schema_privilege('authenticated',oid,'USAGE') authenticated_usage FROM pg_namespace WHERE nspname IN ('public','auth')",
    'api_schema_settings': """SELECT coalesce(d.datname,'*') database,coalesce(r.rolname,'*') role,x setting
        FROM pg_db_role_setting s LEFT JOIN pg_database d ON d.oid=s.setdatabase LEFT JOIN pg_roles r ON r.oid=s.setrole
        CROSS JOIN LATERAL unnest(s.setconfig) x WHERE x LIKE 'pgrst.db_schemas=%'""",
    'default_acl': "SELECT pg_get_userbyid(defaclrole) role,n.nspname schema,defaclobjtype,defaclacl::text acl FROM pg_default_acl a LEFT JOIN pg_namespace n ON n.oid=a.defaclnamespace",
    'profile_constraints': "SELECT conname,contype,pg_get_constraintdef(oid) definition FROM pg_constraint WHERE conrelid='public.reading_profiles'::regclass ORDER BY conname",
    'profile_indexes': "SELECT indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='reading_profiles' ORDER BY indexname",
    'flag': "SELECT count(*) FILTER(WHERE column_name='profile_type') profile_type_columns FROM information_schema.columns WHERE table_schema='public' AND table_name='reading_profiles'",
}


def main() -> int:
    settings = Settings()
    url = make_url(settings.sqlalchemy_url())
    # Only the explicitly authorized development target; never echo the URL.
    if not (url.username == f'postgres.{PROJECT}' and (url.host or '').endswith('.pooler.supabase.com')):
        print('Destino divergente: auditoria interrompida, sem conexão.'); return 1
    report = {'project_reference': PROJECT, 'audited_at_utc': datetime.now(timezone.utc).isoformat(),
              'mode': 'READ ONLY', 'api_exposure': 'unknown', 'results': {}}
    engine = create_engine(url, hide_parameters=True, connect_args={'connect_timeout': 8}, pool_size=1, max_overflow=0)
    try:
        with engine.connect() as connection:
            for name, query in QUERIES.items():
                with connection.begin():
                    connection.execute(text('SET TRANSACTION READ ONLY'))
                    connection.execute(text("SET LOCAL statement_timeout='12s'"))
                    try:
                        report['results'][name] = [dict(row) for row in connection.execute(text(query)).mappings()]
                    except Exception:
                        report['results'][name] = {'unavailable': True}  # Never serialize driver messages.
        destination = Path(__file__).resolve().parents[2] / 'docs/security/family-db-audit.json'
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str)+'\n', encoding='utf-8')
        print('Auditoria somente leitura concluída; relatório sanitizado: docs/security/family-db-audit.json')
        return 0
    except Exception:
        print('Auditoria indisponível; nenhum detalhe de conexão registrado.'); return 1
    finally:
        engine.dispose()


if __name__ == '__main__':
    raise SystemExit(main())
