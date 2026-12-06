"""Revision 0006: offline checks and opt-in local PostgreSQL 17+ tests; never connect to Supabase."""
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
from test_family_predeployment import database, revision, upgrade  # noqa: F401 (fixture)

ROOT = Path(__file__).parents[1]
PAYLOAD = ROOT / 'alembic/versions/sql/editorial_tables_hardening.sql'
TABLES = ('stories', 'chapters', 'scenes', 'collections', 'collection_stories', 'media_assets', 'scene_media')
ALL_SECURED = (*TABLES, 'users', 'reading_profiles', 'reading_progress', 'favorites', 'parental_challenges', 'parental_grants', 'alembic_version')
CLOSED = "SELECT has_table_privilege(:role,to_regclass(:table),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(:role,to_regclass(:table),'SELECT,INSERT,UPDATE,REFERENCES')"


def module():
    spec = spec_from_file_location('editorial_hardening_revision', ROOT / 'alembic/versions/0006_editorial_tables_hardening.py')
    value = module_from_spec(spec); spec.loader.exec_module(value)
    return value


def test_revision_is_chained_reviewable_and_non_destructive():
    migration = module()
    assert migration.down_revision == '0005_family_tables_hardening'
    assert len(migration.revision) <= 32
    output = io.StringIO()
    context = MigrationContext.configure(url='postgresql+psycopg://', opts={'as_sql': True, 'output_buffer': output})
    with Operations.context(context): migration.upgrade()
    sql = output.getvalue()
    for forbidden in ('DROP TABLE', 'DROP COLUMN', 'DELETE FROM', 'UPDATE public.', 'FORCE ROW LEVEL SECURITY', 'CREATE POLICY', 'CASCADE', 'GRANT '):
        assert forbidden not in sql
    assert 'ENABLE ROW LEVEL SECURITY' in sql and 'REVOKE ALL PRIVILEGES' in sql and 'REVOKE SELECT (' in sql
    assert 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES' in sql
    assert 'FOR ROLE' not in sql  # Only the role running the migration; never supabase_admin.
    for table in TABLES: assert f"'{table}'" in sql
    reviewed = (ROOT.parent / 'docs/migrations/0006_editorial_tables_hardening.sql').read_text(encoding='utf-8')
    assert PAYLOAD.read_text(encoding='utf-8').strip().splitlines()[-1] in reviewed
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
    schema, anon, authenticated, backend = (prefix+suffix for prefix in ('test_editorial_', 'test_anon_', 'test_auth_', 'test_backend_'))
    sql = PAYLOAD.read_text(encoding='utf-8').replace('public.', schema+'.').replace("n.nspname='public'", f"n.nspname='{schema}'")
    sql = sql.replace("'public'::regnamespace", f"'{schema}'::regnamespace").replace('IN SCHEMA public', f'IN SCHEMA {schema}')
    sql = sql.replace("'anon'", f"'{anon}'").replace("'authenticated'", f"'{authenticated}'").replace(' anon, authenticated', f' {anon}, {authenticated}')
    try:
        with engine.begin() as c:
            assert int(c.execute(text("SELECT current_setting('server_version_num')")).scalar_one()) >= 170000
            for role in (anon, authenticated, backend): c.execute(text(f'CREATE ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS'))
            c.execute(text(f'CREATE SCHEMA {schema} AUTHORIZATION {backend}'))
            c.execute(text(f'SET LOCAL ROLE {backend}'))
            c.execute(text(f'GRANT USAGE ON SCHEMA {schema} TO {anon}, {authenticated}'))
            # Same shape as the Supabase default ACL: everything new is born exposed.
            c.execute(text(f'ALTER DEFAULT PRIVILEGES IN SCHEMA {schema} GRANT ALL ON TABLES TO {anon}, {authenticated}'))
            c.execute(text(f'ALTER DEFAULT PRIVILEGES IN SCHEMA {schema} GRANT ALL ON SEQUENCES TO {anon}, {authenticated}'))
            for table in TABLES:
                c.execute(text(f'CREATE TABLE {schema}.{table} (id uuid PRIMARY KEY, title text)'))
                c.execute(text(f'GRANT ALL PRIVILEGES ON TABLE {schema}.{table} TO PUBLIC'))
                c.execute(text(f"INSERT INTO {schema}.{table} VALUES ('{uuid4()}', 'demo')"))
            c.execute(text(f'GRANT SELECT(title),UPDATE(title) ON {schema}.stories TO {authenticated}'))
        yield engine, schema, anon, authenticated, backend, sql
    finally:
        with engine.begin() as c:
            c.execute(text(f'DROP SCHEMA IF EXISTS {schema} CASCADE'))
            for role in (anon, authenticated, backend):
                c.execute(text(f'DROP OWNED BY {role}')) if c.execute(text('SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=:r)'), {'r': role}).scalar_one() else None
                c.execute(text(f'DROP ROLE IF EXISTS {role}'))
        engine.dispose()


def test_real_grants_rls_default_acl_owner_access_and_idempotency(postgres):
    engine, schema, anon, authenticated, backend, sql = postgres
    with engine.begin() as c:
        c.execute(text(f'SET LOCAL ROLE {backend}'))
        c.execute(text(sql)); c.execute(text(sql))
        for table in TABLES:
            assert c.execute(text(f'SELECT count(*) FROM {schema}.{table}')).scalar_one() == 1
            assert c.execute(text('SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid=to_regclass(:table)'), {'table': f'{schema}.{table}'}).scalar_one()
            for role in (anon, authenticated):
                assert not c.execute(text(CLOSED), {'role': role, 'table': f'{schema}.{table}'}).scalar_one()
        c.execute(text(f"UPDATE {schema}.stories SET title='owner'"))
        # New objects created by the backend role after 0006 are born closed.
        c.execute(text(f'CREATE TABLE {schema}.created_later (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY)'))
        for role in (anon, authenticated):
            assert not c.execute(text(CLOSED), {'role': role, 'table': f'{schema}.created_later'}).scalar_one()
            assert not c.execute(text(f"SELECT has_sequence_privilege(:role,pg_get_serial_sequence('{schema}.created_later','id'),'USAGE,SELECT,UPDATE')"), {'role': role}).scalar_one()
    for role in (anon, authenticated):
        with pytest.raises(DBAPIError):
            with engine.begin() as c:
                c.execute(text(f'SET LOCAL ROLE {role}')); c.execute(text(f'SELECT * FROM {schema}.stories'))
    # Defense in depth after an accidental grant: RLS without policies returns nothing.
    with engine.begin() as c:
        c.execute(text(f'GRANT SELECT,UPDATE,DELETE ON {schema}.stories TO {anon}'))
        c.execute(text(f'SET LOCAL ROLE {anon}'))
        assert c.execute(text(f'SELECT count(*) FROM {schema}.stories')).scalar_one() == 0
        assert c.execute(text(f'DELETE FROM {schema}.stories')).rowcount == 0


@pytest.mark.parametrize('dependency', ['view', 'policy'])
def test_real_unexpected_dependencies_abort_atomically(postgres, dependency):
    engine, schema, anon, _, backend, sql = postgres
    with engine.begin() as c:
        c.execute(text(f'SET LOCAL ROLE {backend}'))
        if dependency == 'view':
            c.execute(text(f'CREATE VIEW {schema}.exposure AS SELECT * FROM {schema}.stories'))
            c.execute(text(f'GRANT SELECT ON {schema}.exposure TO {anon}'))
        else:
            c.execute(text(f'CREATE POLICY unexpected ON {schema}.stories USING (true)'))
    with pytest.raises(DBAPIError):
        with engine.begin() as c:
            c.execute(text(f'SET LOCAL ROLE {backend}')); c.execute(text(sql))
    with engine.connect() as c:
        assert not c.execute(text('SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass(:table)'), {'table': f'{schema}.chapters'}).scalar_one()
        assert c.execute(text("SELECT has_table_privilege(:role,to_regclass(:table),'SELECT')"), {'role': anon, 'table': f'{schema}.chapters'}).scalar_one()


def test_real_cli_upgrade_head_secures_every_application_table(database):
    engine, url, _, _ = database
    upgrade(url, 'head')
    with engine.begin() as c:
        assert revision(c) == '0008_reading_progress_mode'
        for table in ALL_SECURED:
            assert c.execute(text('SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid=to_regclass(:table)'), {'table': f'public.{table}'}).scalar_one()
            for role in ('anon', 'authenticated'):
                assert not c.execute(text(CLOSED), {'role': role, 'table': f'public.{table}'}).scalar_one()
            c.execute(text(f'SELECT count(*) FROM public.{table}')).scalar_one()  # Owner keeps access.
        c.execute(text('CREATE TABLE public.created_later (id uuid PRIMARY KEY)'))
        assert not c.execute(text(CLOSED), {'role': 'anon', 'table': 'public.created_later'}).scalar_one()
    upgrade(url, 'head')  # Already at head: genuine no-op.
