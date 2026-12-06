"""Non-destructive deployment checkpoints using the actual backend engine.

Only READ ONLY transactions / SET LOCAL ROLE tests. Never provisions identities,
profiles or tokens. Sanitized summaries only; application rows are not printed.
"""
import argparse
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from dotenv import dotenv_values
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from app.core.config import get_settings
from app.core.database import get_engine
from app.core.admin_auth import require_admin
from app.modules.accounts.service import get_account
from app.modules.reading_profiles.security import resolve_owner
from app.modules.reading_profiles.service import list_profiles, owned_profile
from tools.reviewed_family_hardening import validate_backup

ROOT = Path(__file__).resolve().parents[2]
PROJECT = 'ijxpesqxcscyrsnibbly'
SECURED = ('users','reading_profiles','reading_progress','favorites','alembic_version')
EXPECTED_HASHES = {
    'docs/migrations/family_tables_hardening.sql':'606704e0e4f1d680306889d701c4ea871c994403ef594eaf986fc81e8933168a',
    'backend/alembic/versions/0004_reading_profiles_foundation.py':'b0e9453b7699e0af1fee915c984d90bbf208c81f4b9775b792572f10b0b9ea7c',
    'backend/alembic/versions/0005_family_tables_hardening.py':'0cabb7fa53986490122b8de6b7de59d2c1ac8ac555dfc074802472c6d7e4781c',
    'backend/alembic/versions/sql/family_tables_hardening.sql':'2996b888b00c0ef148303fe78512293f1e79113d726d1bd3e57eb70c524d37b0',
}


def require(condition, code):
    if not condition: raise ValueError(code)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--stage', choices=('before','hardened','0004','0005'),required=True)
    parser.add_argument('--backup-manifest',type=Path,required=True)
    args = parser.parse_args()
    summary = {'stage':args.stage,'project_reference':PROJECT,'checked_at_utc':datetime.now(timezone.utc).isoformat(),'passed':False,'mode':'READ ONLY'}
    engine = None
    try:
        manifest = validate_backup(args.backup_manifest)
        require('content_fingerprints' in manifest and 'table_columns' in manifest,'snapshot_fingerprints_required')
        for path,digest in EXPECTED_HASHES.items():
            require(hashlib.sha256((ROOT/path).read_bytes()).hexdigest()==digest,'reviewed_artifact_changed')
        settings = get_settings()
        url = make_url(settings.sqlalchemy_url())
        require(url.username==f'postgres.{PROJECT}' and (url.host or '').endswith('.pooler.supabase.com'),'target_mismatch')
        require(not settings.reading_profiles_enabled,'backend_flag_enabled')
        require(os.environ.get('VITE_READING_PROFILES_ENABLED','false').lower()!='true','frontend_environment_flag_enabled')
        for file in (ROOT/'frontend').glob('.env*'):
            if file.is_file():
                require(str(dotenv_values(file).get('VITE_READING_PROFILES_ENABLED','false')).lower()!='true','frontend_flag_enabled')
        # This is the runtime engine used by FastAPI, not a separate privileged client.
        engine = get_engine()
        with engine.connect() as c:
            with c.begin():
                c.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY'))
                c.execute(text("SET LOCAL statement_timeout='20s'"))
                c.execute(text("SET LOCAL TIME ZONE 'UTC'"))
                require(c.execute(text("SELECT current_setting('server_version')")).scalar_one()=='17.11','server_version_changed')
                role = dict(c.execute(text('SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).mappings().one())
                require(role['rolname']=='postgres' and not role['rolsuper'],'backend_role_changed')
                current = c.execute(text('SELECT version_num FROM public.alembic_version')).scalar_one()
                expected = {'before':'0003_user_display_name','hardened':'0003_user_display_name','0004':'0004_reading_profiles_foundation','0005':'0005_family_tables_hardening'}[args.stage]
                require(current==expected,'unexpected_revision')
                summary.update(revision=current,backend_role=role)
                counts,matched = {},[]
                for table,count in manifest['counts'].items():
                    require(re.fullmatch(r'[a-z_]+',table) is not None,'invalid_snapshot_table')
                    columns = manifest['table_columns'][table]
                    require(all(re.fullmatch(r'[a-z_]+',column) for column in columns),'invalid_snapshot_column')
                    projection = ','.join('"'+column+'"' for column in columns)
                    actual = c.execute(text(f"SELECT count(*),md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' ORDER BY row_to_json(t)::text),'')) FROM (SELECT {projection} FROM public.{table}) t")).one()
                    counts[table] = actual[0]
                    require(actual[0]==count and actual[1]==manifest['content_fingerprints'][table],'snapshot_content_changed_'+table)
                    matched.append(table)
                require({table:counts[table] for table in ('users','stories','chapters','scenes','media_assets')}=={'users':3,'stories':1,'chapters':4,'scenes':25,'media_assets':42},'authorized_counts_changed')
                require(counts['reading_profiles']==0,'unexpected_existing_profiles')
                require(c.execute(text("SELECT count(*) FROM public.users WHERE role='admin'")).scalar_one()==manifest['admins']==1,'administrative_roles_changed')
                summary.update(counts=counts,content_matches_snapshot=matched,admins_preserved=True)
                constraints = [dict(row) for row in c.execute(text("SELECT r.relname table_name,x.conname,pg_get_constraintdef(x.oid) definition,x.convalidated FROM pg_constraint x JOIN pg_class r ON r.oid=x.conrelid JOIN pg_namespace n ON n.oid=r.relnamespace WHERE n.nspname='public' ORDER BY 1,2")).mappings()]
                require(all(item in constraints for item in manifest['constraints']),'original_constraint_changed')
                require(all(item['convalidated'] for item in constraints),'unvalidated_constraint')
                indexes = [dict(row) for row in c.execute(text("SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' ORDER BY 1,2")).mappings()]
                require(all(item in indexes for item in manifest['indexes']),'original_index_changed')
                fields = [dict(row) for row in c.execute(text("SELECT column_name,data_type,character_maximum_length,is_nullable,column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='reading_profiles' AND column_name IN ('profile_type','avatar_key','preferences','archived_at') ORDER BY column_name")).mappings()]
                if args.stage in ('before','hardened'):
                    require(not fields,'unexpected_0004_fields')
                else:
                    mapping = {item['column_name']:item for item in fields}
                    require(set(mapping)=={'profile_type','avatar_key','preferences','archived_at'},'missing_0004_fields')
                    for name,length,default in [('profile_type',10,'child'),('avatar_key',32,'book')]:
                        require(mapping[name]['data_type']=='character varying' and mapping[name]['character_maximum_length']==length and mapping[name]['is_nullable']=='NO' and default in (mapping[name]['column_default'] or ''),'invalid_0004_field')
                    require(mapping['preferences']['data_type']=='jsonb' and mapping['preferences']['is_nullable']=='NO' and '{}' in mapping['preferences']['column_default'],'invalid_preferences')
                    require(mapping['archived_at']['data_type']=='timestamp with time zone' and mapping['archived_at']['is_nullable']=='YES' and mapping['archived_at']['column_default'] is None,'invalid_archive_field')
                    require({'ck_reading_profiles_type','ck_reading_profiles_avatar','ck_reading_profiles_preferences_object'} <= {item['conname'] for item in constraints},'missing_0004_checks')
                    require({'uq_reading_profiles_active_adult','ix_reading_profiles_owner_archived'} <= {item['indexname'] for item in indexes},'missing_0004_indexes')
                    definition = next(item['indexdef'] for item in indexes if item['indexname']=='uq_reading_profiles_active_adult')
                    require('UNIQUE INDEX' in definition and 'adult' in definition and 'archived_at IS NULL' in definition,'invalid_adult_unique_index')
                summary.update(original_constraints_and_indexes_preserved=True,profile_fields=fields)
                tables = []
                for table in SECURED:
                    row = dict(c.execute(text('SELECT pg_get_userbyid(relowner) owner,relrowsecurity rls,relforcerowsecurity force_rls FROM pg_class WHERE oid=to_regclass(:table)'),{'table':'public.'+table}).mappings().one())
                    require(row['owner']==role['rolname'] and not row['force_rls'],'unexpected_table_owner')
                    policies = c.execute(text('SELECT count(*) FROM pg_policy WHERE polrelid=to_regclass(:table)'),{'table':'public.'+table}).scalar_one()
                    require(policies==0,'unexpected_policy')
                    if args.stage!='before':
                        require(row['rls'],'missing_rls')
                        for web_role in ('anon','authenticated'):
                            access = c.execute(text("SELECT has_table_privilege(:role,to_regclass(:table),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(:role,to_regclass(:table),'SELECT,INSERT,UPDATE,REFERENCES')"),{'role':web_role,'table':'public.'+table}).scalar_one()
                            require(not access,'residual_web_privileges')
                    tables.append({'table':table,**row,'policies':policies})
                summary['protected_tables'] = tables
        # Real backend services on a READ ONLY unit of work. No generated JWT or
        # override of HTTP authentication: only the DB authorization layer here.
        with Session(engine) as session:
            session.execute(text('SET TRANSACTION READ ONLY'))
            subjects = session.execute(text('SELECT auth_provider_subject,role FROM public.users')).all()
            for subject,account_role in subjects:
                require(get_account(session,subject).role==account_role,'account_service_failure')
                if account_role=='admin':
                    require(require_admin({'sub':subject},session)['role']=='admin','admin_authorization_failure')
                else:
                    try: require_admin({'sub':subject},session)
                    except HTTPException as error: require(error.status_code==403,'invalid_reader_admin_denial')
                    else: raise ValueError('reader_received_admin')
                if args.stage in ('0004','0005'):
                    owner = resolve_owner(session,{'sub':subject})
                    require(list_profiles(session,owner)==[],'unexpected_family_rows')
                    try: owned_profile(session,owner,uuid4())
                    except HTTPException as error: require(error.status_code==404,'profile_lookup_failure')
                    else: raise ValueError('unexpected_profile')
            session.rollback()
        summary['backend_account_admin_authorization'] = 'passed_against_actual_runtime_database_connection'
        summary['live_supabase_login_tested'] = False
        if args.stage!='before':
            denied = 0
            for role in ('anon','authenticated'):
                for table in SECURED:
                    try:
                        with engine.connect() as c:
                            with c.begin():
                                c.execute(text('SET TRANSACTION READ ONLY'))
                                c.execute(text('SET LOCAL ROLE '+role))
                                c.execute(text('SELECT 1 FROM public.'+table+' LIMIT 0'))
                    except DBAPIError as error:
                        require(getattr(error.orig,'sqlstate',None)=='42501','unexpected_direct_access_error')
                        denied+=1
                    else: raise ValueError('direct_web_access_was_allowed')
            summary['direct_read_denials'] = denied
        summary.update(passed=True,backend_family_flag=False,frontend_family_flags=False)
    except Exception as error:
        # Only our fixed identifiers are safe; never stringify a driver error.
        summary['failure'] = str(error) if type(error) is ValueError else 'verification_unavailable'
    finally:
        if engine is not None: engine.dispose()
    output = ROOT/'docs/security'/('family-deployment-'+args.stage+'.json')
    output.write_text(json.dumps(summary,ensure_ascii=False,indent=2,default=str)+'\n',encoding='utf-8')
    print(json.dumps({key:summary[key] for key in ('stage','passed','revision','counts','failure','direct_read_denials') if key in summary},ensure_ascii=False))
    return 0 if summary['passed'] else 1


if __name__ == '__main__': raise SystemExit(main())
