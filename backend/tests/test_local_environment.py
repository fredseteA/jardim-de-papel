"""Regras de APP_ENV=local. Nenhum teste abre conexão de rede."""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4

import jwt
import pytest
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import SecretStr, ValidationError

from app.core import auth
from app.core.config import Settings

SECRET = 'testing-secret-only-12345678901234567890'
LOCAL_DB = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
REMOTE_DB = 'postgresql://u:senha-que-nao-pode-vazar@remoto.invalid/db'


def verify(monkeypatch, url, app_env):
    monkeypatch.setattr(auth, 'get_settings', lambda: SimpleNamespace(
        app_env=app_env, supabase_url=url, supabase_jwt_audience='authenticated', supabase_jwt_secret=SecretStr(SECRET)))
    now = datetime.now(timezone.utc)
    token = jwt.encode({'sub': str(uuid4()), 'iss': f'{url}/auth/v1', 'aud': 'authenticated', 'iat': now,
                        'exp': now + timedelta(minutes=5)}, SECRET, algorithm='HS256')
    return auth.verify_access_token(HTTPAuthorizationCredentials(scheme='Bearer', credentials=token))


@pytest.mark.parametrize('url,app_env', [
    ('http://127.0.0.1:54321', 'local'), ('http://localhost:54321', 'local'), ('http://[::1]:54321', 'local'),
    ('https://example.supabase.co', None), ('https://example.supabase.co', 'production'),
])
def test_accepted_auth_origins(monkeypatch, url, app_env):
    assert verify(monkeypatch, url, app_env)['aud'] == 'authenticated'


@pytest.mark.parametrize('url,app_env', [
    ('http://remoto.invalid', 'local'), ('http://127.0.0.1.remoto.invalid', 'local'),
    ('http://127.0.0.1:54321', None), ('http://127.0.0.1:54321', 'production'), ('http://127.0.0.1:54321', 'development'),
    ('http://example.supabase.co', None),
])
def test_http_needs_both_local_environment_and_local_host(monkeypatch, url, app_env):
    with pytest.raises(HTTPException) as error:
        verify(monkeypatch, url, app_env)
    assert error.value.status_code == 503


def test_local_environment_accepts_local_services():
    settings = Settings(_env_file=None, app_env='local', database_url=LOCAL_DB, supabase_url='http://127.0.0.1:54321')
    assert '127.0.0.1:54322' in settings.sqlalchemy_url()


@pytest.mark.parametrize('values', [
    {'database_url': REMOTE_DB},
    {'database_url': LOCAL_DB + '?host=remoto.invalid'},
    {'database_url': LOCAL_DB + '?hostaddr=203.0.113.1'},
    {'database_url': 'postgresql:///postgres'},
    {'database_url': LOCAL_DB, 'supabase_url': 'https://remoto.invalid'},
])
def test_local_environment_refuses_remote_services_without_leaking(values):
    with pytest.raises(ValidationError) as error:
        Settings(_env_file=None, **{'app_env': 'local', 'supabase_url': 'http://127.0.0.1:54321', **values})
    assert 'senha-que-nao-pode-vazar' not in str(error.value)


def test_other_environments_keep_remote_configuration(monkeypatch):
    monkeypatch.delenv('APP_ENV', raising=False)
    for app_env in (None, 'production', 'development'):
        settings = Settings(_env_file=None, app_env=app_env, database_url=REMOTE_DB, supabase_url='https://remoto.invalid')
        assert 'remoto.invalid' in settings.sqlalchemy_url()
