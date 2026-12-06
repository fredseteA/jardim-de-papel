from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4
import jwt
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app.core import auth
from app.core.database import get_session
from app.main import app
from app.models import Base, Favorite, ReadingProfile, ReadingProgress, Story, User
from app.api.v1 import reading_profiles as api
from app.modules.reading_profiles import service
from app.modules.reading_profiles.catalog import AVATARS
from app.modules.reading_profiles.schemas import ProfileCreate, ProfileUpdate, ReadingPreferences
from app.modules.reading_profiles.security import FamilyOwner, resolve_owner

SECRET = 'family-profile-tests-only-secret-12345678901234567890'


@compiles(JSONB, 'sqlite')
def compile_jsonb(_type, _compiler, **_kw):
    return 'JSON'


class VerifiedForTest:
    """Trusted test dependency only. There is deliberately no production unlock."""
    def require_verified(self, subject, session_id, action):
        assert subject and session_id is not None and action.startswith('profiles:')


@pytest.fixture
def domain():
    engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
    @event.listens_for(engine, 'connect')
    def foreign_keys(connection, _record):
        connection.execute('PRAGMA foreign_keys=ON')
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as session:
        a = User(auth_provider_subject=str(uuid4()), display_name='Responsável A', role='reader')
        b = User(auth_provider_subject=str(uuid4()), display_name='Responsável B', role='admin')
        session.add_all([a, b]);session.commit()
        owner = resolve_owner(session, {'sub': a.auth_provider_subject, 'session_id': str(uuid4())})
        other = resolve_owner(session, {'sub': b.auth_provider_subject, 'session_id': str(uuid4())})
        yield session, owner, other
    engine.dispose()


def create(db, owner, **values):
    return service.create_profile(db, owner, ProfileCreate(display_name='Leitor', **values), parental=VerifiedForTest())


def test_profiles_belong_to_the_authenticated_owner_and_admin_has_no_family_bypass(domain):
    db, owner, admin = domain
    profile = create(db, owner)
    assert db.get(ReadingProfile, profile.id).user_id == owner.account_id
    assert profile.avatar_key == 'book' and profile.profile_type == 'child'
    assert profile.preferences == ReadingPreferences()
    assert service.list_profiles(db, admin) == []
    assert db.get(User, admin.account_id).role == 'admin'
    with pytest.raises(HTTPException) as denied:
        service.owned_profile(db, admin, profile.id)
    assert denied.value.status_code == 404
    assert 'user_id' not in profile.model_dump() and 'role' not in profile.model_dump()


def test_one_active_adult_per_account_and_restore_conflict(domain):
    db, owner, other = domain
    adult = create(db, owner, profile_type='adult')
    with pytest.raises(HTTPException) as duplicate:
        create(db, owner, profile_type='adult')
    assert duplicate.value.status_code == 409
    create(db, other, profile_type='adult')
    service.archive_profile(db, owner, adult.id, parental=VerifiedForTest())
    replacement = create(db, owner, profile_type='adult')
    with pytest.raises(HTTPException) as restore:
        service.restore_profile(db, owner, adult.id, parental=VerifiedForTest())
    assert restore.value.status_code == 409
    assert service.owned_profile(db, owner, replacement.id).archived_at is None
    service.archive_profile(db, owner, replacement.id, parental=VerifiedForTest())
    assert service.restore_profile(db, owner, adult.id, parental=VerifiedForTest()).archived_at is None


def test_archive_is_reversible_idempotent_and_preserves_activity(domain):
    db, owner, _ = domain
    profile = create(db, owner)
    story = Story(slug='teste-local', title='Somente teste', synopsis='', description='', status='published')
    db.add(story);db.flush()
    db.add_all([Favorite(reading_profile_id=profile.id, story_id=story.id), ReadingProgress(reading_profile_id=profile.id, story_id=story.id, completion_percentage=100)])
    db.commit()
    archived = service.archive_profile(db, owner, profile.id, parental=VerifiedForTest())
    again = service.archive_profile(db, owner, profile.id, parental=VerifiedForTest())
    # SQLite drops timezone metadata; PostgreSQL uses TIMESTAMPTZ.
    assert again.archived_at.replace(tzinfo=timezone.utc) == archived.archived_at.replace(tzinfo=timezone.utc)
    assert service.list_profiles(db, owner) == []
    assert [p.id for p in service.list_profiles(db, owner, 'archived')] == [profile.id]
    assert db.scalar(select(func.count()).select_from(Favorite)) == 1
    assert db.scalar(select(func.count()).select_from(ReadingProgress)) == 1
    assert service.restore_profile(db, owner, profile.id, parental=VerifiedForTest()).id == profile.id


def test_missing_foreign_and_archived_are_indistinguishable_on_reads(domain):
    db, owner, other = domain
    archived = create(db, owner)
    foreign = create(db, other)
    service.archive_profile(db, owner, archived.id, parental=VerifiedForTest())
    details = []
    for identifier in (uuid4(), foreign.id, archived.id):
        with pytest.raises(HTTPException) as missing:
            service.owned_profile(db, owner, identifier)
        assert missing.value.status_code == 404
        details.append(missing.value.detail)
    assert details[0] == details[1] == details[2]
    for operation in (
        lambda: service.update_profile(db, owner, foreign.id, ProfileUpdate(display_name='Intrusão'), parental=VerifiedForTest()),
        lambda: service.archive_profile(db, owner, foreign.id, parental=VerifiedForTest()),
        lambda: service.restore_profile(db, owner, foreign.id, parental=VerifiedForTest()),
    ):
        with pytest.raises(HTTPException) as denied: operation()
        assert denied.value.status_code == 404
    assert service.owned_profile(db, other, foreign.id).display_name == 'Leitor'


def test_mutations_are_fail_closed_without_a_trusted_parental_verifier(domain):
    db, owner, _ = domain
    profile = create(db, owner)
    for operation in (
        lambda: service.create_profile(db, owner, ProfileCreate(display_name='Outro')),
        lambda: service.update_profile(db, owner, profile.id, ProfileUpdate(display_name='Outro')),
        lambda: service.archive_profile(db, owner, profile.id),
        lambda: service.restore_profile(db, owner, profile.id),
    ):
        with pytest.raises(HTTPException) as denied: operation()
        assert denied.value.status_code == 403 and denied.value.detail['code'] == 'parental_verification_required'
    assert len(service.list_profiles(db, owner)) == 1


def test_preferences_are_validated_and_patched_without_resetting_other_fields(domain):
    db, owner, _ = domain
    profile = create(db, owner, preferences=ReadingPreferences(theme='dark'))
    changed = service.update_profile(db, owner, profile.id, ProfileUpdate(display_name=' Ana  Maria ', avatar_key='owl', preferences={'font_size': 24}), parental=VerifiedForTest())
    assert changed.display_name == 'Ana Maria' and changed.avatar_key == 'owl'
    assert changed.preferences.theme == 'dark' and changed.preferences.font_size == 24


@pytest.mark.parametrize('extra', [{'user_id': str(uuid4())}, {'role': 'admin'}, {'archived_at': 'now'}, {'id': str(uuid4())}, {'isParent': True}])
def test_payloads_never_choose_owner_role_or_parental_proof(extra):
    with pytest.raises(ValidationError): ProfileCreate(display_name='Teste', **extra)
    with pytest.raises(ValidationError): ProfileUpdate(display_name='Teste', **extra)


@pytest.mark.parametrize('payload', [{'profile_type': 'admin'}, {'avatar_key': 'https://evil.test/photo'}, {'avatar_key': '../photo'}, {'avatar_key': 'unknown'}, {'display_name': ' '}, {'preferences': {'font_size': 29}}, {'preferences': {'font_size': True}}, {'preferences': {'random': True}}, {'preferences': {'reduce_motion': 'true'}}, {'preferences': {'version': True}}])
def test_invalid_contracts(payload):
    with pytest.raises(ValidationError): ProfileCreate(**{'display_name': 'Teste', **payload})


@pytest.mark.parametrize('payload', [{}, {'preferences': None}, {'display_name': None}, {'avatar_key': None}, {'profile_type': 'adult'}])
def test_invalid_updates(payload):
    with pytest.raises(ValidationError): ProfileUpdate(**payload)


def test_catalog_is_stable_and_does_not_accept_urls():
    assert [key for key, _ in AVATARS] == ['book','rabbit','fox','owl','deer','bird','flower']


def test_http_read_routes_and_writes_without_session(domain, monkeypatch):
    db, owner, other = domain
    own = create(db, owner)
    foreign = create(db, other)
    monkeypatch.setattr(auth, 'get_settings', lambda: SimpleNamespace(supabase_url='https://example.supabase.co', supabase_jwt_audience='authenticated', supabase_jwt_secret=SecretStr(SECRET)))
    monkeypatch.setattr(api, 'get_settings', lambda: SimpleNamespace(reading_profiles_enabled=True))
    app.dependency_overrides[get_session] = lambda: db
    now = datetime.now(timezone.utc)
    token = jwt.encode({'sub': owner.subject, 'iss':'https://example.supabase.co/auth/v1','aud':'authenticated','iat':now,'exp':now+timedelta(minutes=5)}, SECRET, algorithm='HS256')
    headers = {'Authorization': 'Bearer '+token}
    try:
        with TestClient(app) as client:
            assert client.get('/api/v1/reading-profiles').status_code == 401
            assert client.get('/api/v1/reading-profiles',headers={'Authorization':'Bearer invalid'}).status_code == 401
            result = client.get('/api/v1/reading-profiles',headers=headers)
            assert result.status_code == 200 and [p['id'] for p in result.json()] == [str(own.id)]
            assert result.headers['cache-control'] == 'private, no-store'
            assert client.get(f'/api/v1/reading-profiles/{foreign.id}',headers=headers).status_code == 404
            assert client.get('/api/v1/reading-profiles/avatars',headers=headers).status_code == 200
            assert client.get('/api/v1/reading-profiles?status=invalid',headers=headers).status_code == 422
            # Profiles are archived, never deleted. Writes are covered by test_parental.py.
            assert client.delete(f'/api/v1/reading-profiles/{own.id}',headers=headers).status_code == 405
            # A token without session_id can read but never write.
            denied = client.post('/api/v1/reading-profiles',headers=headers,json={'display_name':'Sem sessão'})
            assert denied.status_code == 403 and denied.json()['detail']['code'] == 'parental_verification_required'
            monkeypatch.setattr(api, 'get_settings', lambda: SimpleNamespace(reading_profiles_enabled=False))
            assert client.get('/api/v1/reading-profiles',headers=headers).json()['detail']['code'] == 'reading_profiles_not_enabled'
    finally: app.dependency_overrides.clear()
