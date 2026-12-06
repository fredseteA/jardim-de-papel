"""FAM-02: guardian confirmation. SQLite + fakes by default; opt-in local PostgreSQL 17.

No test contacts Supabase: the prover is exercised with httpx.MockTransport.
"""
import io
import threading
import time
from datetime import datetime, timedelta, timezone
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID, uuid4
import httpx
import jwt
import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import create_engine, event, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app.api.v1 import reading_profiles as profiles_api
from app.core import auth
from app.core.database import get_session
from app.main import app
from app.models import Base, ParentalChallenge, ParentalGrant, ReadingProfile, User
from app.modules.parental import prover as prover_module
from app.modules.parental import service
from app.modules.parental.dependencies import get_password_prover, get_session_authority
from app.modules.parental.prover import AuthorityUnavailable, SupabasePasswordProver
from app.modules.reading_profiles import service as profiles
from app.modules.reading_profiles.schemas import ProfileCreate
from app.modules.reading_profiles.security import resolve_owner
from test_family_predeployment import database, revision, upgrade  # noqa: F401 (fixture)

ROOT = Path(__file__).parents[1]
SECRET = 'parental-tests-only-secret-123456789012345678901234'
ISSUER = 'https://example.supabase.co/auth/v1'
PASSWORD = 'SenhaDeTeste2026'
ALL = ['profiles:archive', 'profiles:create', 'profiles:restore', 'profiles:update']


@compiles(JSONB, 'sqlite')
def compile_jsonb(_type, _compiler, **_kw):
    return 'JSON'


class Clock:
    def __init__(self):
        self.value = datetime(2026, 12, 5, 12, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.value

    def advance(self, **delta):
        self.value += timedelta(**delta)


class FakeAuthority:
    """Stands in for auth.sessions: only the listed (subject, session) pairs are live."""
    def __init__(self):
        self.live = set()

    def is_live(self, _db, subject, session_id):
        return (subject, session_id) in self.live


class FakeProver:
    def __init__(self):
        self.calls = 0
        self.down = False

    def verify_password(self, subject, password):
        self.calls += 1
        if self.down:
            raise AuthorityUnavailable()
        return password == PASSWORD


@pytest.fixture
def family():
    engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
    @event.listens_for(engine, 'connect')
    def foreign_keys(connection, _record):
        connection.execute('PRAGMA foreign_keys=ON')
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as db:
        a = User(auth_provider_subject=str(uuid4()), display_name='Responsável A')
        b = User(auth_provider_subject=str(uuid4()), display_name='Responsável B')
        db.add_all([a, b]); db.commit()
        owner = resolve_owner(db, {'sub': a.auth_provider_subject, 'session_id': str(uuid4())})
        twin = resolve_owner(db, {'sub': a.auth_provider_subject, 'session_id': str(uuid4())})  # Same guardian, other device.
        other = resolve_owner(db, {'sub': b.auth_provider_subject, 'session_id': str(uuid4())})
        authority = FakeAuthority()
        for value in (owner, twin, other):
            authority.live.add((UUID(value.subject), value.session_id))
        yield SimpleNamespace(db=db, owner=owner, twin=twin, other=other, authority=authority, prover=FakeProver(), clock=Clock(), engine=engine)
    engine.dispose()


def challenge(f, owner=None, scopes=ALL):
    return service.create_challenge(f.db, owner or f.owner, scopes, authority=f.authority, now=f.clock)


def verify(f, challenge_id, password=PASSWORD, owner=None):
    return service.verify_challenge(f.db, owner or f.owner, challenge_id, password, authority=f.authority, prover=f.prover, now=f.clock)


def verifier(f, owner=None):
    return service.DatabaseParentalVerifier(f.db, owner or f.owner, f.authority, now=f.clock)


def require(f, action='profiles:create', owner=None):
    owner = owner or f.owner
    verifier(f, owner).require_verified(owner.subject, owner.session_id, action)


def code(error):
    return error.value.detail['code'] if isinstance(error.value.detail, dict) else error.value.status_code


def test_password_proof_issues_a_session_bound_grant(family):
    f = family
    with pytest.raises(HTTPException) as before: require(f)
    assert code(before) == 'parental_verification_required'
    issued = challenge(f, scopes=['profiles:update', 'profiles:create'])
    assert issued.scopes == ['profiles:create', 'profiles:update']
    assert issued.expires_at == f.clock() + timedelta(minutes=2)
    grant = verify(f, issued.id)
    assert grant.expires_at == f.clock() + timedelta(minutes=5)
    require(f, 'profiles:create'); require(f, 'profiles:update')
    with pytest.raises(HTTPException) as scope: require(f, 'profiles:archive')
    assert code(scope) == 'parental_verification_required'
    stored = f.db.scalar(select(ParentalGrant))
    # Nothing secret is persisted: only identity, session, scopes and times.
    assert PASSWORD not in repr({c.name: getattr(stored, c.key) for c in ParentalGrant.__table__.columns})
    f.clock.advance(minutes=4, seconds=59); require(f)
    f.clock.advance(seconds=1)
    with pytest.raises(HTTPException) as expired: require(f)
    assert code(expired) == 'parental_verification_required'


def test_grant_does_not_cross_sessions_or_accounts(family):
    f = family
    verify(f, challenge(f).id)
    require(f)
    for intruder in (f.twin, f.other):
        with pytest.raises(HTTPException) as denied: require(f, owner=intruder)
        assert code(denied) == 'parental_verification_required'
    # A verifier bound to one owner refuses identities passed by a caller.
    with pytest.raises(HTTPException):
        verifier(f).require_verified(f.other.subject, f.owner.session_id, 'profiles:create')
    with pytest.raises(HTTPException):
        verifier(f).require_verified(f.owner.subject, f.twin.session_id, 'profiles:create')


def test_ended_session_and_revocation_fail_closed(family):
    f = family
    verify(f, challenge(f).id)
    f.authority.live.discard((UUID(f.owner.subject), f.owner.session_id))
    with pytest.raises(HTTPException) as ended: require(f)
    assert code(ended) == 'parental_verification_required'
    f.authority.live.add((UUID(f.owner.subject), f.owner.session_id))
    require(f)
    service.revoke_authorization(f.db, f.owner, now=f.clock)
    with pytest.raises(HTTPException) as revoked: require(f)
    assert code(revoked) == 'parental_verification_required'


def test_challenges_are_single_use_short_lived_and_session_bound(family):
    f = family
    used = challenge(f)
    verify(f, used.id)
    with pytest.raises(HTTPException) as reuse: verify(f, used.id)
    assert code(reuse) == 'parental_challenge_invalid'
    late = challenge(f)
    f.clock.advance(minutes=2)
    with pytest.raises(HTTPException) as expired: verify(f, late.id)
    assert code(expired) == 'parental_challenge_invalid'
    mine = challenge(f)
    for intruder in (f.twin, f.other):
        with pytest.raises(HTTPException) as foreign: verify(f, mine.id, owner=intruder)
        assert code(foreign) == 'parental_challenge_invalid'
    with pytest.raises(HTTPException) as missing: verify(f, uuid4())
    assert code(missing) == 'parental_challenge_invalid'
    assert f.prover.calls == 1  # Invalid challenges never reach Auth.
    verify(f, mine.id)  # Still usable by its own session.


def test_wrong_password_attempts_are_limited_per_account(family):
    f = family
    for _ in range(5):
        with pytest.raises(HTTPException) as wrong: verify(f, challenge(f).id, 'errada')
        assert code(wrong) == 'parental_password_invalid'
    for attempt in (lambda: challenge(f), lambda: challenge(f, owner=f.twin)):
        with pytest.raises(HTTPException) as limited: attempt()
        assert code(limited) == 'parental_attempts_exceeded' and limited.value.headers['Retry-After'] == '900'
    assert f.db.scalar(select(ParentalGrant)) is None
    challenge(f, owner=f.other)  # Other families are unaffected.
    f.clock.advance(minutes=15)
    verify(f, challenge(f).id)
    require(f)


def test_limit_also_applies_to_challenges_issued_before_the_failures(family):
    f = family
    pending = [challenge(f) for _ in range(6)]
    for item in pending[:5]:
        with pytest.raises(HTTPException): verify(f, item.id, 'errada')
    with pytest.raises(HTTPException) as limited: verify(f, pending[5].id)
    assert code(limited) == 'parental_attempts_exceeded'
    assert f.prover.calls == 5


def test_authority_outage_never_grants_and_is_not_a_failure(family):
    f = family
    f.prover.down = True
    issued = challenge(f)
    with pytest.raises(HTTPException) as down: verify(f, issued.id)
    assert down.value.status_code == 503 and code(down) == 'parental_verification_unavailable'
    stored = f.db.get(ParentalChallenge, issued.id)
    assert stored.consumed_at is not None and stored.succeeded is None
    assert f.db.scalar(select(ParentalGrant)) is None
    assert service.recent_failures(f.db, f.owner, f.clock()) == 0


def test_session_ended_during_proof_grants_nothing(family):
    f = family
    issued = challenge(f)
    f.authority.live.clear()
    with pytest.raises(HTTPException) as ended: verify(f, issued.id)
    assert ended.value.status_code == 401
    assert f.db.scalar(select(ParentalGrant)) is None
    with pytest.raises(HTTPException) as again: challenge(f)
    assert again.value.status_code == 401


def test_new_proof_replaces_the_previous_grant(family):
    f = family
    verify(f, challenge(f, scopes=['profiles:archive']).id)
    f.clock.advance(minutes=1)
    verify(f, challenge(f, scopes=['profiles:create']).id)
    require(f, 'profiles:create')
    with pytest.raises(HTTPException): require(f, 'profiles:archive')
    grants = f.db.scalars(select(ParentalGrant).order_by(ParentalGrant.issued_at)).all()
    assert [g.revoked_at is not None for g in grants] == [True, False]


def test_token_without_session_cannot_start_a_confirmation(family):
    f = family
    detached = resolve_owner(f.db, {'sub': f.owner.subject})
    with pytest.raises(HTTPException) as denied: challenge(f, owner=detached)
    assert code(denied) == 'parental_verification_required'
    service.revoke_authorization(f.db, detached)  # No session: nothing to revoke, no error.


def test_profile_writes_use_the_real_verifier(family):
    f = family
    with pytest.raises(HTTPException) as denied:
        profiles.create_profile(f.db, f.owner, ProfileCreate(display_name='Bia'), parental=verifier(f))
    assert code(denied) == 'parental_verification_required'
    verify(f, challenge(f, scopes=['profiles:create']).id)
    created = profiles.create_profile(f.db, f.owner, ProfileCreate(display_name='Bia'), parental=verifier(f))
    with pytest.raises(HTTPException):
        profiles.archive_profile(f.db, f.owner, created.id, parental=verifier(f))
    assert f.db.get(ReadingProfile, created.id).archived_at is None


# ---------- HTTP ----------

def token_for(owner, session=True):
    now = datetime.now(timezone.utc)
    claims = {'sub': owner.subject, 'iss': ISSUER, 'aud': 'authenticated', 'iat': now, 'exp': now + timedelta(minutes=5)}
    if session:
        claims['session_id'] = str(owner.session_id)
    return {'Authorization': 'Bearer ' + jwt.encode(claims, SECRET, algorithm='HS256')}


@pytest.fixture
def client(family, monkeypatch):
    f = family
    monkeypatch.setattr(auth, 'get_settings', lambda: SimpleNamespace(supabase_url='https://example.supabase.co', supabase_jwt_audience='authenticated', supabase_jwt_secret=SecretStr(SECRET)))
    monkeypatch.setattr(profiles_api, 'get_settings', lambda: SimpleNamespace(reading_profiles_enabled=True))
    app.dependency_overrides[get_session] = lambda: f.db
    app.dependency_overrides[get_session_authority] = lambda: f.authority
    app.dependency_overrides[get_password_prover] = lambda: f.prover
    try:
        with TestClient(app) as value:
            yield value
    finally:
        app.dependency_overrides.clear()


def confirm(client, headers, scopes=ALL, password=PASSWORD):
    issued = client.post('/api/v1/account/parental/challenges', headers=headers, json={'scopes': scopes})
    assert issued.status_code == 201 and issued.headers['cache-control'] == 'private, no-store'
    return client.post(f"/api/v1/account/parental/challenges/{issued.json()['id']}/verify", headers=headers, json={'password': password})


def test_http_profile_lifecycle_requires_confirmation(family, client):
    f = family
    me, intruder = token_for(f.owner), token_for(f.other)
    base = '/api/v1/reading-profiles'
    blocked = client.post(base, headers=me, json={'display_name': 'Bia'})
    assert blocked.status_code == 403 and blocked.json()['detail']['code'] == 'parental_verification_required'
    wrong = confirm(client, me, password='errada')
    assert wrong.status_code == 403 and wrong.json()['detail']['code'] == 'parental_password_invalid'
    granted = confirm(client, me)
    assert granted.status_code == 200 and granted.headers['cache-control'] == 'private, no-store'
    assert sorted(granted.json()['scopes']) == ALL and 'token' not in granted.text
    created = client.post(base, headers=me, json={'display_name': 'Bia', 'avatar_key': 'fox'})
    assert created.status_code == 201 and created.headers['cache-control'] == 'private, no-store'
    profile_id = created.json()['id']
    changed = client.patch(f'{base}/{profile_id}', headers=me, json={'display_name': 'Beatriz'})
    assert changed.status_code == 200 and changed.json()['display_name'] == 'Beatriz'
    assert client.post(f'{base}/{profile_id}/archive', headers=me).json()['archived_at'] is not None
    assert client.post(f'{base}/{profile_id}/restore', headers=me).json()['archived_at'] is None
    # Another family, even with its own grant, sees 404, never the profile.
    assert confirm(client, intruder).status_code == 200
    assert client.patch(f'{base}/{profile_id}', headers=intruder, json={'display_name': 'Intruso'}).status_code == 404
    assert client.post(f'{base}/{profile_id}/archive', headers=intruder).status_code == 404
    revoked = client.delete('/api/v1/account/parental/authorization', headers=me)
    assert revoked.status_code == 204 and revoked.headers['cache-control'] == 'private, no-store'
    assert client.patch(f'{base}/{profile_id}', headers=me, json={'display_name': 'Bia'}).status_code == 403
    assert client.delete(f'{base}/{profile_id}', headers=me).status_code == 405


def test_http_contracts_and_secrets(family, client):
    f = family
    me = token_for(f.owner)
    url = '/api/v1/account/parental/challenges'
    for scopes in ([], ['account:update'], ['profiles:create', 'profiles:create'], ['family:settings']):
        assert client.post(url, headers=me, json={'scopes': scopes}).status_code == 422
    assert client.post(url, headers=me, json={'scopes': ['profiles:create'], 'session_id': str(uuid4())}).status_code == 422
    issued = client.post(url, headers=me, json={'scopes': ['profiles:create']}).json()
    leaked = client.post(f"{url}/{issued['id']}/verify", headers=me, json={'password': PASSWORD, 'email': 'outro@jardim.test'})
    assert leaked.status_code == 422 and PASSWORD not in leaked.text
    assert client.post(f"{url}/{issued['id']}/verify", headers=me, json={'password': ''}).status_code == 422
    assert client.post(url, json={'scopes': ['profiles:create']}).status_code == 401
    without_session = client.post(url, headers=token_for(f.owner, session=False), json={'scopes': ['profiles:create']})
    assert without_session.status_code == 403
    f.prover.down = True
    down = client.post(f"{url}/{issued['id']}/verify", headers=me, json={'password': PASSWORD})
    assert down.status_code == 503 and PASSWORD not in down.text


def test_http_flag_closes_parental_routes(family, client, monkeypatch):
    monkeypatch.setattr(profiles_api, 'get_settings', lambda: SimpleNamespace(reading_profiles_enabled=False))
    result = client.post('/api/v1/account/parental/challenges', headers=token_for(family.owner), json={'scopes': ['profiles:create']})
    assert result.status_code == 503 and result.json()['detail']['code'] == 'reading_profiles_not_enabled'


# ---------- Supabase prover (mocked transport, never the network) ----------

@pytest.fixture
def supabase(monkeypatch):
    settings = SimpleNamespace(supabase_url='https://example.supabase.co', supabase_jwt_audience='authenticated',
                               supabase_jwt_secret=SecretStr(SECRET), supabase_service_role_key=SecretStr('service-key-test'), app_env=None)
    monkeypatch.setattr(auth, 'get_settings', lambda: settings)
    monkeypatch.setattr(prover_module, 'get_settings', lambda: settings)
    return settings


def auth_server(subject, *, token_claims=None, password_status=200, error_code=None, logout_status=204, admin_status=200):
    seen = []

    def handler(request: httpx.Request):
        seen.append(request)
        path = request.url.path
        if path == f'/auth/v1/admin/users/{subject}':
            assert request.headers['authorization'] == 'Bearer service-key-test'
            return httpx.Response(admin_status, json={'id': str(subject), 'email': 'responsavel@jardim.test'})
        if path == '/auth/v1/token':
            assert request.url.params['grant_type'] == 'password'
            if password_status != 200:
                return httpx.Response(password_status, json={'error_code': error_code, 'msg': 'x'})
            now = datetime.now(timezone.utc)
            claims = {'sub': str(subject), 'iss': ISSUER, 'aud': 'authenticated', 'iat': now, 'exp': now + timedelta(minutes=5),
                      'session_id': str(uuid4()), 'amr': [{'method': 'password', 'timestamp': int(now.timestamp())}], **(token_claims or {})}
            return httpx.Response(200, json={'access_token': jwt.encode(claims, SECRET, algorithm='HS256'), 'refresh_token': 'r'})
        if path == '/auth/v1/logout':
            assert request.url.params['scope'] == 'local' and request.headers['authorization'].startswith('Bearer ey')
            return httpx.Response(logout_status)
        return httpx.Response(404)
    return httpx.MockTransport(handler), seen


def paths(seen):
    return [request.url.path for request in seen]


def test_prover_accepts_the_right_password_and_closes_the_proof_session(supabase):
    subject = uuid4()
    transport, seen = auth_server(subject)
    assert SupabasePasswordProver(transport).verify_password(subject, PASSWORD) is True
    assert paths(seen) == [f'/auth/v1/admin/users/{subject}', '/auth/v1/token', '/auth/v1/logout']
    body = seen[1].read().decode()
    assert '"email":"responsavel@jardim.test"' in body.replace(' ', '')  # E-mail from Admin API, by subject.


def test_prover_rejects_wrong_password_without_a_session(supabase):
    subject = uuid4()
    transport, seen = auth_server(subject, password_status=400, error_code='invalid_credentials')
    assert SupabasePasswordProver(transport).verify_password(subject, 'errada') is False
    assert '/auth/v1/logout' not in paths(seen)


@pytest.mark.parametrize('scenario', [
    {'admin_status': 404}, {'admin_status': 500},
    {'password_status': 429, 'error_code': 'over_request_rate_limit'},
    {'password_status': 400, 'error_code': 'email_not_confirmed'},
    {'password_status': 500},
    {'logout_status': 500},
    {'token_claims': {'amr': [{'method': 'otp'}]}},
    {'token_claims': {'aud': 'other'}},
])
def test_prover_fails_closed_and_still_closes_sessions(supabase, scenario):
    subject = uuid4()
    transport, seen = auth_server(subject, **scenario)
    with pytest.raises(AuthorityUnavailable) as error:
        SupabasePasswordProver(transport).verify_password(subject, PASSWORD)
    assert PASSWORD not in repr(error.value) and str(error.value) == ''
    if '/auth/v1/token' in paths(seen) and scenario.get('password_status', 200) == 200:
        assert paths(seen)[-1] == '/auth/v1/logout'


def test_prover_rejects_token_of_another_subject(supabase):
    subject = uuid4()
    transport, seen = auth_server(subject, token_claims={'sub': str(uuid4())})
    with pytest.raises(AuthorityUnavailable):
        SupabasePasswordProver(transport).verify_password(subject, PASSWORD)
    assert paths(seen)[-1] == '/auth/v1/logout'


def test_prover_network_errors_and_missing_configuration(supabase):
    def broken(_request):
        raise httpx.ConnectError('offline')
    with pytest.raises(AuthorityUnavailable):
        SupabasePasswordProver(httpx.MockTransport(broken)).verify_password(uuid4(), PASSWORD)
    supabase.supabase_service_role_key = None
    with pytest.raises(AuthorityUnavailable):
        SupabasePasswordProver(httpx.MockTransport(broken)).verify_password(uuid4(), PASSWORD)
    supabase.supabase_service_role_key = SecretStr('k'); supabase.supabase_url = 'http://example.supabase.co'
    with pytest.raises(AuthorityUnavailable):
        SupabasePasswordProver(httpx.MockTransport(broken)).verify_password(uuid4(), PASSWORD)


# ---------- Migration 0007 ----------

def migration():
    spec = spec_from_file_location('parental_revision', ROOT / 'alembic/versions/0007_parental_grants.py')
    value = module_from_spec(spec); spec.loader.exec_module(value)
    return value


def test_revision_is_chained_closed_and_stores_no_secrets():
    module = migration()
    assert module.down_revision == '0006_editorial_tables_hardening' and len(module.revision) <= 32
    output = io.StringIO()
    context = MigrationContext.configure(url='postgresql+psycopg://', opts={'as_sql': True, 'output_buffer': output})
    with Operations.context(context): module.upgrade()
    sql = output.getvalue()
    for table in module.TABLES:
        assert f'CREATE TABLE {table}' in sql
    assert 'ENABLE ROW LEVEL SECURITY' in sql and 'REVOKE ALL PRIVILEGES' in sql
    for forbidden in ('DROP ', 'DELETE FROM', 'FORCE ROW LEVEL SECURITY', 'CREATE POLICY', 'GRANT ', 'password ', 'token'):
        assert forbidden not in sql
    reviewed = (ROOT.parent / 'docs/migrations/0007_parental_grants.sql').read_text(encoding='utf-8')
    assert 'CREATE TABLE parental_grants' in reviewed and "UPDATE alembic_version SET version_num='0007_parental_grants'" in reviewed


def test_real_postgres_tables_closed_constraints_and_atomic_consumption(database):
    engine, url, _, _ = database
    upgrade(url, 'head')
    with engine.begin() as c:
        assert revision(c) == '0008_reading_progress_mode'
        for table in ('parental_challenges', 'parental_grants'):
            assert c.execute(text('SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid=to_regclass(:t)'), {'t': f'public.{table}'}).scalar_one()
            for role in ('anon', 'authenticated'):
                assert not c.execute(text("SELECT has_table_privilege(:r,to_regclass(:t),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(:r,to_regclass(:t),'SELECT,INSERT,UPDATE,REFERENCES')"), {'r': role, 't': f'public.{table}'}).scalar_one()
    with Session(engine, expire_on_commit=False) as db:
        user = User(auth_provider_subject=str(uuid4()), display_name='Responsável de teste'); db.add(user); db.commit()
        owner = resolve_owner(db, {'sub': user.auth_provider_subject, 'session_id': str(uuid4())})
        now = datetime.now(timezone.utc)
        db.add(ParentalGrant(account_id=owner.account_id, subject=UUID(owner.subject), session_id=owner.session_id, scopes=ALL,
                             password_verified_at=now, issued_at=now, expires_at=now + timedelta(minutes=6)))
        with pytest.raises(IntegrityError): db.commit()  # The database also caps a grant at 5 minutes.
        db.rollback()
    authority = FakeAuthority(); authority.live.add((UUID(owner.subject), owner.session_id))

    class SlowProver:
        calls = 0
        def verify_password(self, subject, password):
            SlowProver.calls += 1; time.sleep(0.3); return password == PASSWORD

    with Session(engine) as db:
        issued = service.create_challenge(db, owner, ['profiles:create'], authority=authority)
    results = []

    def attempt():
        with Session(engine) as db:
            try:
                service.verify_challenge(db, owner, issued.id, PASSWORD, authority=authority, prover=SlowProver())
                results.append('granted')
            except HTTPException as error:
                results.append(error.detail['code'])
    threads = [threading.Thread(target=attempt) for _ in range(2)]
    for thread in threads: thread.start()
    for thread in threads: thread.join(10)
    assert sorted(results) == ['granted', 'parental_challenge_invalid'] and SlowProver.calls == 1
    with Session(engine) as db:
        assert db.scalar(select(text('count(*)')).select_from(ParentalGrant)) == 1
        service.DatabaseParentalVerifier(db, owner, authority).require_verified(owner.subject, owner.session_id, 'profiles:create')
        db.rollback()
