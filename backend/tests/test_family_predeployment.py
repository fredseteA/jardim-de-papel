"""Real CLI migration rehearsal, exact public schema, isolated local databases.

No Supabase connection, production data or synthetic Alembic stamping. The local
application owner has neither SUPERUSER nor BYPASSRLS.
"""
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from uuid import uuid4
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from app.core.admin_auth import require_admin
from app.models import MediaAsset, Story, Chapter, Scene, SceneMedia, User
from app.modules.accounts.service import get_account, bootstrap_account

ROOT = Path(__file__).parents[1]
TABLES = ('users','stories','chapters','scenes','media_assets','collections','collection_stories','scene_media','reading_profiles','reading_progress','favorites')
SECURED = ('users','reading_profiles','reading_progress','favorites','alembic_version')


def fingerprints(connection, columns):
    return {table:connection.execute(text(f"SELECT count(*),md5(coalesce(string_agg(row_to_json(t)::text,E'\\n' ORDER BY row_to_json(t)::text),'')) FROM (SELECT {','.join(names)} FROM public.{table}) t")).one() for table,names in columns.items()}


@pytest.fixture
def database():
    value = os.environ.get('TEST_DATABASE_URL')
    if not value: pytest.skip('PostgreSQL local isolado não configurado; nenhum acesso remoto permitido')
    url = make_url(value)
    if url.host not in ('localhost','127.0.0.1','::1') or url.get_backend_name() != 'postgresql' or not (url.database or '').startswith('test_'):
        pytest.fail('Somente PostgreSQL local test_* é permitido')
    control = create_engine(url, hide_parameters=True, isolation_level='AUTOCOMMIT')
    name, owner = 'test_predeploy_'+uuid4().hex, 'test_owner_'+uuid4().hex
    created_roles = []
    engine = None
    try:
        with control.connect() as c:
            for role in ('anon','authenticated'):
                if not c.execute(text('SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=:role)'),{'role':role}).scalar_one():
                    c.execute(text(f'CREATE ROLE {role} NOLOGIN NOSUPERUSER NOBYPASSRLS')); created_roles.append(role)
            c.execute(text(f'CREATE ROLE {owner} NOLOGIN NOSUPERUSER NOBYPASSRLS'))
            c.execute(text(f'CREATE DATABASE {name} OWNER {owner}'))
        # Startup SET ROLE makes the real migration CLI use the restricted owner.
        local_url = url.set(database=name).update_query_dict({'options':f'-crole={owner}'})
        engine = create_engine(local_url, hide_parameters=True)
        with engine.begin() as c:
            assert c.execute(text('SELECT current_user')).scalar_one() == owner
            assert not c.execute(text('SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname=current_user')).scalar_one()
            c.execute(text('GRANT USAGE ON SCHEMA public TO anon,authenticated'))
            c.execute(text('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated'))
        yield engine, local_url, name, owner
    finally:
        if engine: engine.dispose()
        with control.connect() as c:
            c.execute(text(f'DROP DATABASE IF EXISTS {name} WITH (FORCE)'))
            c.execute(text(f'DROP ROLE IF EXISTS {owner}'))
            for role in created_roles: c.execute(text(f'DROP ROLE {role}'))
        control.dispose()


def upgrade(url, revision):
    environment = {**os.environ, 'DATABASE_URL':url.render_as_string(hide_password=False)}
    process = subprocess.run([sys.executable,'-m','alembic','upgrade',revision], cwd=ROOT,
        env=environment,capture_output=True,timeout=45)
    # Never echo child stderr: it could contain connection parameters on failure.
    assert process.returncode == 0, 'Local migration CLI failed; inspect only sanitized local diagnostics'


def failed_upgrade(url, target):
    result = subprocess.run([sys.executable,'-m','alembic','upgrade',target],cwd=ROOT,
        env={**os.environ,'DATABASE_URL':url.render_as_string(hide_password=False)},capture_output=True,timeout=45)
    assert result.returncode != 0


def revision(c):
    return c.execute(text('SELECT version_num FROM public.alembic_version')).scalar_one()


def secured(c):
    for table in SECURED:
        assert c.execute(text('SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid=to_regclass(:table)'),{'table':f'public.{table}'}).scalar_one()
        for role in ('anon','authenticated'):
            assert not c.execute(text("SELECT has_table_privilege(:role,to_regclass(:table),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(:role,to_regclass(:table),'SELECT,INSERT,UPDATE,REFERENCES')"),{'role':role,'table':f'public.{table}'}).scalar_one()


@pytest.mark.parametrize('early_hardening',[False,True],ids=['A_0004_then_0005','B_hardening_then_0004_then_0005'])
def test_exact_alembic_sequence_preserves_content_and_reconciles_versions(database, early_hardening):
    engine,url,_,_ = database
    upgrade(url,'0003_user_display_name')
    admin_subject, reader_subject = str(uuid4()), str(uuid4())
    with Session(engine) as session:
        admin = User(auth_provider_subject=admin_subject,display_name='Admin de teste',role='admin')
        reader = User(auth_provider_subject=reader_subject,display_name='Responsável de teste',role='reader')
        media = MediaAsset(storage_provider='frontend',storage_bucket='',storage_path='test-only.webp',media_type='image',mime_type='image/webp',asset_metadata={'demo':True})
        session.add_all([admin,reader,media]); session.flush()
        story = Story(slug='predeployment-test',title='Somente teste isolado',status='published',cover_asset_id=media.id)
        session.add(story); session.flush()
        chapter = Chapter(story_id=story.id,title='Capítulo de teste',display_order=1)
        session.add(chapter);session.flush()
        scene = Scene(chapter_id=chapter.id,display_order=1,narrative_text='Conteúdo exclusivo do teste isolado.')
        session.add(scene);session.flush()
        session.add(SceneMedia(scene_id=scene.id,media_asset_id=media.id,role='illustration'))
        profile = uuid4()
        session.execute(text("INSERT INTO reading_profiles(id,user_id,display_name) VALUES(:id,:owner,'Perfil legado de teste')"),{'id':profile,'owner':reader.id})
        session.execute(text('INSERT INTO favorites(reading_profile_id,story_id) VALUES(:profile,:story)'),{'profile':profile,'story':story.id})
        session.execute(text('INSERT INTO reading_progress(id,reading_profile_id,story_id,chapter_id,scene_id) VALUES(:id,:profile,:story,:chapter,:scene)'),{'id':uuid4(),'profile':profile,'story':story.id,'chapter':chapter.id,'scene':scene.id})
        session.commit()
    with engine.connect() as c:
        columns = {table:[row[0] for row in c.execute(text("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=:table ORDER BY ordinal_position"),{'table':table})] for table in TABLES}
        baseline = fingerprints(c,columns)
        assert revision(c) == '0003_user_display_name'
    if early_hardening:
        # Execute exact standalone artifact, not a rewritten test-only approximation.
        # The script owns BEGIN/COMMIT; AUTOCOMMIT avoids transaction nesting.
        with engine.connect().execution_options(isolation_level='AUTOCOMMIT') as c:
            with c.connection.driver_connection.cursor() as cursor:
                cursor.execute((ROOT.parent/'docs/migrations/family_tables_hardening.sql').read_text(encoding='utf-8'),prepare=False)
        with engine.connect() as c:
            assert revision(c) == '0003_user_display_name'
            secured(c)
    upgrade(url,'0004_reading_profiles_foundation')
    with engine.connect() as c:
        assert revision(c) == '0004_reading_profiles_foundation'
        assert fingerprints(c,columns) == baseline
        assert c.execute(text('SELECT profile_type,avatar_key,preferences,archived_at FROM reading_profiles')).one() == ('child','book',{},None)
        names = set(c.execute(text("SELECT conname FROM pg_constraint WHERE conrelid='public.reading_profiles'::regclass")).scalars())
        assert {'ck_reading_profiles_type','ck_reading_profiles_avatar','ck_reading_profiles_preferences_object'} <= names
        indexes = set(c.execute(text("SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename='reading_profiles'")).scalars())
        assert {'uq_reading_profiles_active_adult','ix_reading_profiles_owner_archived'} <= indexes
        if early_hardening: secured(c)  # New columns did not reintroduce grants.
    upgrade(url,'0005_family_tables_hardening')
    with engine.connect() as c:
        assert revision(c) == '0005_family_tables_hardening'
        secured(c)
        assert fingerprints(c,columns) == baseline
    # Backend authorization uses the actual post-hardening PostgreSQL connection.
    with Session(engine) as session:
        assert get_account(session,admin_subject).role == 'admin'
        assert bootstrap_account(session,admin_subject,'Ignorado').role == 'admin'
        assert require_admin({'sub':admin_subject},session)['role'] == 'admin'
        with pytest.raises(HTTPException) as denied: require_admin({'sub':reader_subject},session)
        assert denied.value.status_code == 403
    # Bootstrap above is idempotent, including complete stored rows.
    with engine.connect() as c: assert fingerprints(c,columns) == baseline
    for role in ('anon','authenticated'):
        for table in SECURED:
            with pytest.raises(DBAPIError):
                with engine.begin() as c:
                    c.execute(text(f'SET LOCAL ROLE {role}')); c.execute(text(f'SELECT * FROM public.{table}'))
    upgrade(url,'0005_family_tables_hardening')  # Genuine no-op, not synthetic stamping.
    with engine.connect() as c: assert revision(c) == '0005_family_tables_hardening'


def test_failed_0004_does_not_advance_revision_or_apply_0005(database):
    engine,url,_,_ = database
    upgrade(url,'0003_user_display_name')
    with engine.begin() as c: c.execute(text('ALTER TABLE reading_profiles ADD COLUMN profile_type text'))
    failed_upgrade(url,'0004_reading_profiles_foundation')
    with engine.connect() as c:
        assert revision(c) == '0003_user_display_name'
        assert not c.execute(text("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='reading_profiles' AND column_name='avatar_key')")).scalar_one()
        assert not c.execute(text("SELECT relrowsecurity FROM pg_class WHERE oid='public.users'::regclass")).scalar_one()


def test_failed_0005_preserves_successful_0004_revision(database):
    engine,url,_,_ = database
    upgrade(url,'0004_reading_profiles_foundation')
    with engine.begin() as c: c.execute(text('CREATE POLICY unexpected ON users USING(true)'))
    failed_upgrade(url,'0005_family_tables_hardening')
    with engine.connect() as c:
        assert revision(c) == '0004_reading_profiles_foundation'
        assert not c.execute(text("SELECT relrowsecurity FROM pg_class WHERE oid='public.users'::regclass")).scalar_one()


def test_application_backup_restore_in_isolated_database(database, tmp_path):
    value = os.environ.get('FAMILY_BACKUP_ARCHIVE')
    binary = os.environ.get('PGTOOLS_BIN')
    if not value or not binary: pytest.skip('Arquivo local e pg_restore necessários para ensaio opcional de recuperação')
    archive = Path(value).resolve()
    manifest = json.loads(archive.with_suffix('.validation.json').read_text(encoding='utf-8'))
    assert manifest['project_reference'] == 'ijxpesqxcscyrsnibbly' and manifest['valid']
    with archive.open('rb') as stream: assert hashlib.file_digest(stream,'sha256').hexdigest() == manifest['sha256']
    engine,url,name,owner = database
    assert url.host in ('localhost','127.0.0.1','::1') and name.startswith('test_predeploy_')
    # Select only the 11 application tables and Alembic ledger plus their data,
    # constraints and indexes. Never restore managed Supabase schemas/credentials.
    toc = subprocess.run([str(Path(binary)/'pg_restore.exe'),'--list',str(archive)],capture_output=True,timeout=30)
    assert toc.returncode == 0
    selected = []
    for line in toc.stdout.decode('utf-8').splitlines():
        if any(f' {kind} public ' in line for kind in ('TABLE','TABLE DATA','CONSTRAINT','FK CONSTRAINT','INDEX')):
            selected.append(line)
    assert selected
    listing = tmp_path/'application-restore.list'
    listing.write_text('\n'.join(selected)+'\n',encoding='utf-8')
    env = {**os.environ,'PGHOST':url.host,'PGPORT':str(url.port),'PGUSER':url.username,
        'PGPASSWORD':url.password or '', 'PGDATABASE':name,'PGSSLMODE':'disable',
        'PGOPTIONS':f'-crole={owner}'}  # Local loopback test cluster, SCRAM; no remote TLS changed.
    process = subprocess.run([str(Path(binary)/'pg_restore.exe'),'--no-password','--exit-on-error',
        '--single-transaction','--no-owner','--no-privileges','--use-list='+str(listing),'--dbname='+name,str(archive)],
        env=env,capture_output=True,timeout=60)
    assert process.returncode == 0, 'Isolated application restore failed (no secret-bearing driver output)'
    with engine.connect() as c:
        assert revision(c) == '0003_user_display_name'
        assert {table:c.execute(text(f'SELECT count(*) FROM public.{table}')).scalar_one() for table in TABLES} == manifest['counts']
        assert c.execute(text("SELECT count(*) FROM users WHERE role='admin'")).scalar_one() == manifest['admins']
        columns = {table:[row[0] for row in c.execute(text("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=:table ORDER BY ordinal_position"),{'table':table})] for table in TABLES}
        baseline = fingerprints(c,columns)
    with engine.connect().execution_options(isolation_level='AUTOCOMMIT') as c:
        with c.connection.driver_connection.cursor() as cursor:
            cursor.execute((ROOT.parent/'docs/migrations/family_tables_hardening.sql').read_text(encoding='utf-8'),prepare=False)
    upgrade(url,'0004_reading_profiles_foundation')
    upgrade(url,'0005_family_tables_hardening')
    with engine.connect() as c:
        assert revision(c) == '0005_family_tables_hardening'
        secured(c)
        assert fingerprints(c,columns) == baseline
