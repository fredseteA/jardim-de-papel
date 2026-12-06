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
from app.models import User


def migration():
    path = Path(__file__).parents[1] / 'alembic/versions/0004_reading_profiles_foundation.py'
    spec = spec_from_file_location('family_profile_migration', path)
    module = module_from_spec(spec);spec.loader.exec_module(module)
    return module


def test_upgrade_sql_is_additive_and_revision_fits_alembic_column():
    module = migration()
    assert module.down_revision == '0003_user_display_name' and len(module.revision) <= 32
    output = io.StringIO()
    context = MigrationContext.configure(url='postgresql+psycopg://', opts={'as_sql':True,'literal_binds':True,'output_buffer':output})
    with Operations.context(context): module.upgrade()
    sql = output.getvalue()
    assert sql.count('ADD COLUMN') == 4
    assert 'DROP ' not in sql and 'DELETE ' not in sql and 'UPDATE ' not in sql
    assert 'JSONB' in sql and 'TIMESTAMP WITH TIME ZONE' in sql
    assert "WHERE profile_type = 'adult' AND archived_at IS NULL" in sql
    assert 'CREATE UNIQUE INDEX uq_reading_profiles_active_adult' in sql
    assert 'ck_reading_profiles_type' in sql and 'ck_reading_profiles_avatar' in sql
    assert 'ck_reading_profiles_preferences_object' in sql
    assert 'FOREIGN KEY' not in sql  # Existing relationships are never rebuilt.


def test_downgrade_only_removes_new_metadata_never_profiles_or_reading_rows():
    output = io.StringIO()
    context = MigrationContext.configure(url='postgresql+psycopg://',opts={'as_sql':True,'output_buffer':output})
    with Operations.context(context): migration().downgrade()
    sql = output.getvalue()
    assert 'DROP TABLE' not in sql and 'DELETE ' not in sql
    assert sql.count('DROP COLUMN') == 4
    assert 'stories' not in sql and 'reading_progress' not in sql and 'favorites' not in sql


def test_upgrade_preserves_existing_profile_on_isolated_local_postgres():
    value = os.environ.get('TEST_DATABASE_URL')
    if not value: pytest.skip('TEST_DATABASE_URL ausente; migration PostgreSQL real não executada')
    url = make_url(value)
    if url.get_backend_name() != 'postgresql' or url.host not in ('localhost','127.0.0.1','::1') or not (url.database or '').startswith('test_'):
        pytest.fail('Teste exige PostgreSQL local em banco test_*; nenhum acesso remoto permitido')
    engine = create_engine(url, connect_args={'connect_timeout':5})
    schema = 'test_profile_migration_'+uuid4().hex
    owner, profile = uuid4(), uuid4()
    try:
        with engine.begin() as connection:
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
            connection.execute(text(f'SET LOCAL search_path TO "{schema}"'))
            User.__table__.create(connection)
            connection.execute(text('CREATE TABLE reading_profiles (id UUID PRIMARY KEY,user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,display_name VARCHAR(80) NOT NULL,created_at TIMESTAMPTZ DEFAULT now() NOT NULL,updated_at TIMESTAMPTZ DEFAULT now() NOT NULL)'))
            connection.execute(text('INSERT INTO users (id,role) VALUES (:id,\'admin\')'),{'id':owner})
            connection.execute(text('INSERT INTO reading_profiles (id,user_id,display_name) VALUES (:id,:owner,\'Legado\')'),{'id':profile,'owner':owner})
            context = MigrationContext.configure(connection)
            with Operations.context(context): migration().upgrade()
            row = connection.execute(text('SELECT id,user_id,display_name,profile_type,avatar_key,preferences,archived_at FROM reading_profiles')).one()
            assert tuple(row[:5]) == (profile,owner,'Legado','child','book')
            assert row.preferences == {} and row.archived_at is None
            assert connection.execute(text('SELECT role FROM users')).scalar_one() == 'admin'
            assert connection.execute(text("SELECT count(*) FROM pg_constraint WHERE conrelid='reading_profiles'::regclass AND contype='f'")).scalar_one() == 1
            adult = uuid4()
            connection.execute(text("INSERT INTO reading_profiles(id,user_id,display_name,profile_type) VALUES (:id,:owner,'Adulto','adult')"), {'id':adult,'owner':owner})
            with pytest.raises(DBAPIError):
                with connection.begin_nested():
                    connection.execute(text("INSERT INTO reading_profiles(id,user_id,display_name,profile_type) VALUES (:id,:owner,'Outro','adult')"), {'id':uuid4(),'owner':owner})
            connection.execute(text('UPDATE reading_profiles SET archived_at=now() WHERE id=:id'), {'id':adult})
            connection.execute(text("INSERT INTO reading_profiles(id,user_id,display_name,profile_type) VALUES (:id,:owner,'Novo adulto','adult')"), {'id':uuid4(),'owner':owner})
            for assignment in ("profile_type='admin'", "avatar_key='unknown'", "preferences='[]'::jsonb", "preferences=NULL"):
                with pytest.raises(DBAPIError):
                    with connection.begin_nested():
                        connection.execute(text('UPDATE reading_profiles SET '+assignment+' WHERE id=:id'), {'id':profile})
    finally:
        with engine.begin() as connection: connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        engine.dispose()
