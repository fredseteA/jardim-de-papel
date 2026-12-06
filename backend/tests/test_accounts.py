from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import Session

from app.core import auth
from app.core.database import get_session
from app.main import app
from app.models import User
from app.modules.accounts.service import account_statement

SECRET = 'account-tests-only-secret-12345678901234567890'
SUBJECT = str(uuid4())


def token(subject=SUBJECT, **overrides):
    now = datetime.now(timezone.utc)
    claims = {'sub': subject, 'iss': 'https://example.supabase.co/auth/v1', 'aud': 'authenticated', 'iat': now, 'exp': now + timedelta(minutes=5)}
    claims.update(overrides)
    return jwt.encode(claims, SECRET, algorithm='HS256')


def headers(subject=SUBJECT, **overrides):
    return {'Authorization': f'Bearer {token(subject, **overrides)}'}


@pytest.fixture
def environment(tmp_path, monkeypatch):
    monkeypatch.setattr(auth, 'get_settings', lambda: SimpleNamespace(supabase_url='https://example.supabase.co', supabase_jwt_audience='authenticated', supabase_jwt_secret=SecretStr(SECRET)))
    engine = create_engine(f'sqlite:///{tmp_path / "accounts.db"}', connect_args={'check_same_thread': False, 'timeout': 20})
    User.__table__.create(engine)
    def db():
        with Session(engine) as session:
            yield session
    app.dependency_overrides[get_session] = db
    try:
        with TestClient(app) as client:
            yield client, engine
    finally:
        app.dependency_overrides.clear()
        engine.dispose()


@pytest.mark.parametrize('path,method', [('/api/v1/account/me', 'get'), ('/api/v1/account/bootstrap', 'post'), ('/api/v1/account/me', 'patch')])
def test_missing_invalid_expired_identity(environment, path, method):
    client, _ = environment
    def request(value=None):
        options = {'json': {'display_name': 'Responsável'}} if method != 'get' else {}
        return getattr(client, method)(path, headers=value or {}, **options)
    for value in [None, {'Authorization': 'Bearer invalid'}, headers(exp=datetime.now(timezone.utc)-timedelta(seconds=1)), headers(aud='other'), headers(iss='https://wrong.invalid'), headers(subject='not-a-uuid')]:
        assert request(value).status_code == 401


def test_new_repeated_and_self_account(environment):
    client, engine = environment
    missing = client.get('/api/v1/account/me', headers=headers())
    assert missing.status_code == 404
    assert missing.json()['detail']['code'] == 'account_not_provisioned'
    created = client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': '  Maria   José  '})
    assert created.status_code == 200
    assert created.json() == {'id': created.json()['id'], 'display_name': 'Maria José', 'role': 'reader'}
    repeated = client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': 'Outro nome'})
    assert repeated.json() == created.json()
    assert client.get('/api/v1/account/me', headers=headers()).json() == created.json()
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(User)) == 1
    assert client.get('/api/v1/admin/me', headers=headers()).status_code == 403


def test_concurrent_bootstrap_requests_create_one_account(environment):
    client, engine = environment
    def bootstrap(_):
        return client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': 'Responsável'})
    with ThreadPoolExecutor(max_workers=8) as pool:
        responses = list(pool.map(bootstrap, range(16)))
    assert all(response.status_code == 200 for response in responses)
    assert len({response.json()['id'] for response in responses}) == 1
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(User)) == 1


def test_bootstrap_preserves_legacy_administrator(environment):
    client, engine = environment
    identifier = uuid4()
    with Session(engine) as session:
        session.add(User(id=identifier, auth_provider_subject=SUBJECT, role='admin', display_name=None))
        session.commit()
    response = client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': 'Não sobrescrever'})
    assert response.status_code == 200
    assert response.json() == {'id': str(identifier), 'role': 'admin', 'display_name': None}
    assert client.get('/api/v1/admin/me', headers=headers()).status_code == 200


@pytest.mark.parametrize('extra', [{'role': 'admin'}, {'id': str(uuid4())}, {'auth_provider_subject': str(uuid4())}, {'user_id': str(uuid4())}])
def test_payload_cannot_select_identity_or_role(environment, extra):
    client, engine = environment
    assert client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': 'Responsável', **extra}).status_code == 422
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(User)) == 0


@pytest.mark.parametrize('name', ['', ' ', 'X', 'X'*81, None, 123, 'Nome\nInjetado', 'Nome\x00Teste'])
def test_invalid_name(environment, name):
    client, _ = environment
    assert client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': name}).status_code == 422


def test_accounts_are_isolated_and_token_metadata_never_grants_admin(environment):
    client, _ = environment
    first = client.post('/api/v1/account/bootstrap', headers=headers(role='admin', user_metadata={'role': 'admin'}), json={'display_name': 'Primeiro'}).json()
    other = str(uuid4())
    assert client.get('/api/v1/account/me', headers=headers(other)).status_code == 404
    second = client.post('/api/v1/account/bootstrap', headers=headers(other), json={'display_name': 'Segundo'}).json()
    assert first['id'] != second['id']
    assert first['role'] == second['role'] == 'reader'
    assert client.get('/api/v1/account/me', headers=headers()).json() == first
    assert client.get('/api/v1/account/me', headers=headers(other)).json() == second


def test_postgres_uses_atomic_conflict_without_updates():
    sql = str(account_statement(SUBJECT, 'Nome').compile(dialect=postgresql.dialect()))
    assert 'ON CONFLICT (auth_provider_subject) DO NOTHING' in sql
    assert 'DO UPDATE' not in sql


def test_admin_authorization_still_works_before_name_migration(environment, tmp_path):
    client, _ = environment
    legacy = create_engine(f'sqlite:///{tmp_path / "legacy.db"}', connect_args={'check_same_thread': False})
    with legacy.begin() as connection:
        connection.execute(text('CREATE TABLE users (id CHAR(32) PRIMARY KEY, auth_provider_subject VARCHAR(255) UNIQUE, role VARCHAR(20))'))
        connection.execute(text('INSERT INTO users (id, auth_provider_subject, role) VALUES (:id, :subject, :role)'), {'id': uuid4().hex, 'subject': SUBJECT, 'role': 'admin'})
    def old_schema():
        with Session(legacy) as session:
            yield session
    app.dependency_overrides[get_session] = old_schema
    try:
        response = client.get('/api/v1/admin/me', headers=headers())
        assert response.status_code == 200 and response.json()['role'] == 'admin'
    finally:
        legacy.dispose()


def test_provisioning_rolls_back_and_sanitizes_database_failures():
    from fastapi import HTTPException
    from sqlalchemy.exc import OperationalError
    from unittest.mock import Mock
    from app.modules.accounts.service import bootstrap_account
    session = Mock()
    session.execute.side_effect = OperationalError('private-query', {}, Exception('private-secret'))
    with pytest.raises(HTTPException) as error:
        bootstrap_account(session, SUBJECT, 'Nome')
    assert error.value.status_code == 503
    assert 'private' not in repr(error.value.detail)
    assert error.value.detail['code'] == 'account_service_unavailable'
    session.rollback.assert_called_once()


def test_update_own_name_preserves_identity_role_and_other_accounts(environment):
    client, engine = environment
    other_subject = str(uuid4())
    with Session(engine) as session:
        admin = User(id=uuid4(), auth_provider_subject=SUBJECT, role='admin', display_name='Nome original')
        other = User(id=uuid4(), auth_provider_subject=other_subject, role='reader', display_name='Outra pessoa')
        session.add_all([admin, other]); session.commit()
        admin_id = str(admin.id)
    response = client.patch('/api/v1/account/me', headers=headers(), json={'display_name':'  Nome   atualizado  '})
    assert response.status_code == 200
    assert response.json() == {'id':admin_id,'display_name':'Nome atualizado','role':'admin'}
    assert client.get('/api/v1/account/me',headers=headers()).json()['display_name']=='Nome atualizado'
    assert client.get('/api/v1/account/me',headers=headers(other_subject)).json()['display_name']=='Outra pessoa'
    assert client.get('/api/v1/admin/me',headers=headers()).status_code==200
    for payload in [{'display_name':'Nome','role':'admin'},{'display_name':'Nome','id':admin_id},{'display_name':'Nome','auth_provider_subject':other_subject},{'display_name':' '},{'display_name':'X'*81}]:
        assert client.patch('/api/v1/account/me',headers=headers(),json=payload).status_code==422
    assert client.patch('/api/v1/account/me',headers=headers(str(uuid4())),json={'display_name':'Nome'}).status_code==404


def test_missing_name_column_returns_actionable_sanitized_error():
    from fastapi import HTTPException
    from sqlalchemy.exc import ProgrammingError
    from unittest.mock import Mock
    from app.modules.accounts.service import get_account, bootstrap_account
    class UndefinedColumn(Exception):
        sqlstate = '42703'
    for operation in (lambda db: get_account(db, SUBJECT), lambda db: bootstrap_account(db, SUBJECT, 'Nome')):
        session = Mock()
        problem = ProgrammingError('private-query', {}, UndefinedColumn('private-connection'))
        session.scalar.side_effect = problem
        session.execute.side_effect = problem
        with pytest.raises(HTTPException) as error:
            operation(session)
        assert error.value.status_code == 503
        assert error.value.detail['code'] == 'account_schema_not_ready'
        assert 'private' not in repr(error.value.detail)
        session.rollback.assert_called_once()


@pytest.mark.parametrize('raw,expected', [
    ('Ana', 'Ana'),
    ('Ana Maria de Oliveira', 'Ana Maria de Oliveira'),
    ('  João   Luís da  Conceição  ', 'João Luís da Conceição'),
    ('Érica D’Ávila', 'Érica D’Ávila'),
    ('Á' * 80, 'Á' * 80),
])
def test_full_name_roundtrip_without_artificial_split(environment, raw, expected):
    client, _ = environment
    initial = client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': 'Nome original'}).json()
    changed = client.patch('/api/v1/account/me', headers=headers(), json={'display_name': raw})
    assert changed.status_code == 200
    assert changed.json() == {**initial, 'display_name': expected}
    assert client.get('/api/v1/account/me', headers=headers()).json() == changed.json()


@pytest.mark.parametrize('extra', [
    {'role': 'admin'}, {'user_id': str(uuid4())}, {'id': str(uuid4())},
    {'auth_provider_subject': str(uuid4())}, {'email': 'another@example.test'},
    {'password': 'test-only-not-a-real-password'}, {'reading_profile_id': str(uuid4())},
])
def test_update_allowlist_rejects_forbidden_fields_without_changes(environment, extra):
    client, _ = environment
    original = client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': 'Ana Maria de Oliveira'}).json()
    result = client.patch('/api/v1/account/me', headers=headers(), json={'display_name': 'Nome alterado', **extra})
    assert result.status_code == 422
    assert client.get('/api/v1/account/me', headers=headers()).json() == original
    assert client.get('/api/v1/admin/me', headers=headers()).status_code == 403


@pytest.mark.parametrize('invalid', ['', ' ', 'X', 'Á' * 81, 'Nome\nTeste', 'Nome\x00Teste'])
def test_update_invalid_name_preserves_current_data(environment, invalid):
    client, _ = environment
    original = client.post('/api/v1/account/bootstrap', headers=headers(), json={'display_name': 'Ana Maria de Oliveira'}).json()
    assert client.patch('/api/v1/account/me', headers=headers(), json={'display_name': invalid}).status_code == 422
    assert client.get('/api/v1/account/me', headers=headers()).json() == original
