"""Offline checks and opt-in PostgreSQL 17+ tests; never connect to Supabase."""
import io
import os
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from uuid import uuid4
import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from tools.prepare_family_hardening import render_sql

ROOT = Path(__file__).parents[1]
PAYLOAD = ROOT / 'alembic/versions/sql/family_tables_hardening.sql'
TABLES = ('users', 'reading_profiles', 'reading_progress', 'favorites')
SECURED_TABLES = (*TABLES, 'alembic_version')


def module():
    spec = spec_from_file_location('family_hardening_revision', ROOT / 'alembic/versions/0005_family_tables_hardening.py')
    value = module_from_spec(spec); spec.loader.exec_module(value)
    return value


def test_revision_and_review_sql_are_reproducible_and_non_destructive():
    migration = module()
    assert migration.down_revision == '0004_reading_profiles_foundation'
    assert len(migration.revision) <= 32
    output = io.StringIO()
    context = MigrationContext.configure(url='postgresql+psycopg://', opts={'as_sql': True, 'output_buffer': output})
    with Operations.context(context): migration.upgrade()
    sql = output.getvalue()
    for forbidden in ('DROP TABLE', 'DROP COLUMN', 'DELETE FROM', 'UPDATE public.', 'FORCE ROW LEVEL SECURITY', 'CREATE POLICY', 'CASCADE'):
        assert forbidden not in sql
    assert 'ENABLE ROW LEVEL SECURITY' in sql and 'REVOKE ALL PRIVILEGES' in sql
    assert 'REVOKE SELECT (' in sql and 'has_any_column_privilege' in sql
    assert 'pg_has_role' in sql and 'pg_rewrite' in sql and 'prosecdef' in sql
    assert (ROOT.parent / 'docs/migrations/family_tables_hardening.sql').read_text(encoding='utf-8') == render_sql()
    with pytest.raises(RuntimeError): migration.downgrade()


@pytest.fixture
def postgres():
    value = os.environ.get('TEST_DATABASE_URL')
    if not value:
        pytest.skip('PostgreSQL local ausente: grants/RLS reais ainda precisam ser executados; nenhum acesso remoto')
    url = make_url(value)
    if url.get_backend_name() != 'postgresql' or url.host not in ('localhost', '127.0.0.1', '::1') or not (url.database or '').startswith('test_'):
        pytest.fail('TEST_DATABASE_URL precisa apontar a PostgreSQL local em banco test_*')
    engine = create_engine(url, hide_parameters=True, connect_args={'connect_timeout': 5})
    suffix = uuid4().hex
    schema, anon, authenticated, inherited, backend = (prefix+suffix for prefix in ('test_family_', 'test_anon_', 'test_auth_', 'test_inherit_', 'test_backend_'))
    roles = (anon, authenticated, inherited, backend)
    sql = PAYLOAD.read_text(encoding='utf-8').replace('public.', schema+'.').replace("n.nspname='public'", f"n.nspname='{schema}'")
    sql = sql.replace("'anon'", f"'{anon}'").replace("'authenticated'", f"'{authenticated}'")
    sql = sql.replace('PUBLIC, anon, authenticated', f'PUBLIC, {anon}, {authenticated}')
    try:
        with engine.begin() as c:
            assert int(c.execute(text("SELECT current_setting('server_version_num')")).scalar_one()) >= 170000
            for role in roles: c.execute(text(f'CREATE ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS'))
            c.execute(text(f'CREATE SCHEMA {schema} AUTHORIZATION {backend}'))
            c.execute(text(f'SET LOCAL ROLE {backend}'))
            c.execute(text(f'GRANT USAGE ON SCHEMA {schema} TO {anon}, {authenticated}'))
            c.execute(text(f"CREATE TABLE {schema}.users (id uuid PRIMARY KEY,role text NOT NULL,auth_provider_subject text UNIQUE)"))
            c.execute(text(f'CREATE TABLE {schema}.reading_profiles (id uuid PRIMARY KEY,user_id uuid REFERENCES {schema}.users(id))'))
            for table in ('reading_progress', 'favorites'):
                c.execute(text(f'CREATE TABLE {schema}.{table} (id uuid PRIMARY KEY,reading_profile_id uuid REFERENCES {schema}.reading_profiles(id))'))
            for table in TABLES:
                c.execute(text(f'GRANT ALL PRIVILEGES ON TABLE {schema}.{table} TO PUBLIC, {anon}, {authenticated}'))
                c.execute(text(f'INSERT INTO {schema}.{table} (id'+(',role' if table == 'users' else '')+") VALUES ('"+str(uuid4())+"'"+(",'admin'" if table == 'users' else '')+')'))
            c.execute(text(f'GRANT SELECT(role),UPDATE(role) ON {schema}.users TO {authenticated}'))
            c.execute(text(f'CREATE TABLE {schema}.alembic_version(version_num varchar(32) PRIMARY KEY)'))
            c.execute(text(f"INSERT INTO {schema}.alembic_version VALUES ('0003_user_display_name')"))
            c.execute(text(f'GRANT ALL PRIVILEGES ON {schema}.alembic_version TO PUBLIC, {anon}, {authenticated}'))
        yield engine, schema, anon, authenticated, inherited, backend, sql
    finally:
        # Only randomly generated test_* identifiers in the explicitly local test database.
        with engine.begin() as c:
            c.execute(text(f'DROP SCHEMA IF EXISTS {schema} CASCADE'))
            for role in roles: c.execute(text(f'DROP ROLE IF EXISTS {role}'))
        engine.dispose()


def test_real_grants_rls_owner_access_and_idempotency(postgres):
    engine, schema, anon, authenticated, _, backend, sql = postgres
    with engine.begin() as c:
        c.execute(text(f'SET LOCAL ROLE {backend}'))
        assert c.execute(text('SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user')).scalar_one() is False
        c.execute(text(sql)); c.execute(text(sql))
        for table in SECURED_TABLES:
            assert c.execute(text(f'SELECT count(*) FROM {schema}.{table}')).scalar_one() == 1
            assert c.execute(text('SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass(:table)'), {'table':f'{schema}.{table}'}).scalar_one()
            for role in (anon, authenticated):
                assert not c.execute(text("SELECT has_table_privilege(:role,to_regclass(:table),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')"), {'role':role,'table':f'{schema}.{table}'}).scalar_one()
                assert not c.execute(text("SELECT has_any_column_privilege(:role,to_regclass(:table),'SELECT,INSERT,UPDATE,REFERENCES')"), {'role':role,'table':f'{schema}.{table}'}).scalar_one()
    for role in (anon, authenticated):
        with pytest.raises(DBAPIError):
            with engine.begin() as c:
                c.execute(text(f'SET LOCAL ROLE {role}')); c.execute(text(f'SELECT * FROM {schema}.users'))
    # Defense in depth even after an accidental SELECT/INSERT grant: no policies.
    with engine.begin() as c:
        c.execute(text(f'GRANT SELECT,INSERT,UPDATE,DELETE ON {schema}.users TO {authenticated}'))
        c.execute(text(f'SET LOCAL ROLE {authenticated}'))
        c.execute(text("SELECT set_config('request.jwt.claims',:claims,true)"), {'claims':'{"role":"admin","user_metadata":{"isParent":true}}'})
        assert c.execute(text(f'SELECT count(*) FROM {schema}.users')).scalar_one() == 0
        assert c.execute(text(f"UPDATE {schema}.users SET role='reader'")).rowcount == 0
        assert c.execute(text(f'DELETE FROM {schema}.users')).rowcount == 0
    with pytest.raises(DBAPIError):
        with engine.begin() as c:
            c.execute(text(f'SET LOCAL ROLE {authenticated}'))
            c.execute(text(f"INSERT INTO {schema}.users VALUES (:id,'reader',null)"), {'id':uuid4()})
    with engine.begin() as c:
        c.execute(text(f'SET LOCAL ROLE {backend}'))
        c.execute(text(f"UPDATE {schema}.users SET role=role"))
        assert c.execute(text(f'SELECT role FROM {schema}.users')).scalar_one() == 'admin'


@pytest.mark.parametrize('dependency', ['view', 'function', 'inherited_grant', 'policy'])
def test_real_unexpected_dependencies_abort_atomically(postgres, dependency):
    engine, schema, anon, authenticated, inherited, backend, sql = postgres
    with engine.begin() as c:
        if dependency == 'view':
            c.execute(text(f'CREATE VIEW {schema}.exposure AS SELECT * FROM {schema}.users'))
            c.execute(text(f'GRANT SELECT ON {schema}.exposure TO {anon}'))
        elif dependency == 'function':
            c.execute(text(f"CREATE FUNCTION {schema}.exposure() RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'"))
        elif dependency == 'inherited_grant':
            c.execute(text(f'GRANT {inherited} TO {authenticated}'))
            c.execute(text(f'GRANT SELECT ON {schema}.users TO {inherited}'))
        else:
            c.execute(text(f'CREATE POLICY unexpected ON {schema}.users USING (true)'))
    with pytest.raises(DBAPIError):
        with engine.begin() as c:
            c.execute(text(f'SET LOCAL ROLE {backend}'))
            c.execute(text(sql))
    with engine.connect() as c:
        assert not c.execute(text('SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass(:table)'), {'table':f'{schema}.users'}).scalar_one()
        assert c.execute(text("SELECT has_table_privilege(:role,to_regclass(:table),'SELECT')"), {'role':anon,'table':f'{schema}.users'}).scalar_one()
