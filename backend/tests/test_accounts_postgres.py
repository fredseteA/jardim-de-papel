"""Real PostgreSQL concurrency, exclusively in a disposable local test schema."""
import os
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4
import pytest
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session
from app.models import User
from app.modules.accounts.service import bootstrap_account


def test_postgres_concurrent_account_provisioning():
    value = os.environ.get('TEST_DATABASE_URL')
    if not value:
        pytest.skip('TEST_DATABASE_URL não configurada para PostgreSQL local isolado')
    url = make_url(value)
    if url.get_backend_name() != 'postgresql' or url.host not in ('localhost', '127.0.0.1', '::1') or not (url.database or '').startswith('test_'):
        pytest.fail('O teste exige PostgreSQL local com banco test_*; nenhum acesso remoto é permitido')
    schema = 'test_accounts_' + uuid4().hex
    control = create_engine(url, connect_args={'connect_timeout': 5})
    engine = None
    try:
        with control.begin() as connection:
            connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        engine = create_engine(url, connect_args={'connect_timeout': 5, 'options': f'-csearch_path={schema}'})
        User.__table__.create(engine)
        subject = str(uuid4())
        def bootstrap(_):
            with Session(engine) as session:
                return bootstrap_account(session, subject, 'Responsável de teste')
        with ThreadPoolExecutor(max_workers=8) as pool:
            accounts = list(pool.map(bootstrap, range(16)))
        assert len({account.id for account in accounts}) == 1
        with Session(engine) as session:
            assert session.scalar(select(func.count()).select_from(User)) == 1
    finally:
        if engine is not None:
            engine.dispose()
        with control.begin() as connection:
            connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        control.dispose()
