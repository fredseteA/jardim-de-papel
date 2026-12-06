"""LEI-14: per-profile reading progress. SQLite by default; opt-in local PostgreSQL 17."""
import io
from datetime import datetime, timedelta, timezone
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
import jwt
import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app.api.v1 import reading_profiles as api
from app.core import auth
from app.core.database import get_session
from app.main import app
from app.models import Base, Chapter, ReadingProfile, ReadingProgress, Scene, Story, User
from app.modules.reading_profiles import service as profiles
from app.modules.reading_profiles.schemas import ProfileCreate
from app.modules.reading_profiles.security import resolve_owner
from app.modules.reading_progress import service
from app.modules.reading_progress.schemas import ProgressWrite
from test_family_predeployment import database, revision, upgrade  # noqa: F401 (fixture)

ROOT = Path(__file__).parents[1]
SECRET = 'progress-tests-only-secret-1234567890123456789012345'


@compiles(JSONB, 'sqlite')
def compile_jsonb(_type, _compiler, **_kw):
    return 'JSON'


class VerifiedForTest:
    """Only to create fixtures; progress itself never receives a verifier."""
    def require_verified(self, subject, session_id, action):
        assert action.startswith('profiles:')


def add_story(db, slug, status='published', chapters=(2, 1)):
    """Story with chapters inserted out of order, so ordering must come from display_order."""
    story = Story(slug=slug, title='Somente teste', synopsis='', description='', status=status)
    db.add(story); db.flush()
    layout = []
    for order in reversed(range(len(chapters))):
        chapter = Chapter(story_id=story.id, title=f'Capítulo {order}', display_order=order)
        db.add(chapter); db.flush()
        scenes = []
        for position in reversed(range(chapters[order])):
            scene = Scene(chapter_id=chapter.id, display_order=position, narrative_text='Texto de teste')
            db.add(scene); db.flush()
            scenes.insert(0, scene.id)
        layout.insert(0, (chapter.id, scenes))
    db.commit()
    return story, [(chapter, scene) for chapter, scenes in layout for scene in scenes]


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
        owner = resolve_owner(db, {'sub': a.auth_provider_subject})
        other = resolve_owner(db, {'sub': b.auth_provider_subject})
        create = lambda who, name: profiles.create_profile(db, who, ProfileCreate(display_name=name), parental=VerifiedForTest())
        bia, leo, foreign = create(owner, 'Bia'), create(owner, 'Léo'), create(other, 'Outra')
        story, positions = add_story(db, 'historia-teste')
        yield SimpleNamespace(db=db, owner=owner, other=other, bia=bia, leo=leo, foreign=foreign, story=story, positions=positions)
    engine.dispose()


def write(chapter, scene, mode='immersive', completed=False):
    return ProgressWrite(chapter_id=chapter, scene_id=scene, mode=mode, completed=completed)


def test_progress_is_per_profile_computed_by_the_server_and_upserted(family):
    f = family
    assert service.get_progress(f.db, f.owner, f.bia.id, f.story.id) is None
    first = service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(*f.positions[0]))
    assert first.percentage == 33 and not first.completed and first.mode == 'immersive'
    second = service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(*f.positions[1], mode='traditional'))
    assert second.percentage == 67 and second.mode == 'traditional' and second.last_read_at >= first.last_read_at
    assert f.db.scalar(select(func.count()).select_from(ReadingProgress)) == 1
    assert service.get_progress(f.db, f.owner, f.bia.id, f.story.id) == second
    assert service.get_progress(f.db, f.owner, f.leo.id, f.story.id) is None  # Siblings do not share progress.
    done = service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(*f.positions[2], completed=True))
    assert done.completed and done.percentage == 100
    stored = f.db.scalar(select(ReadingProgress))
    assert float(stored.completion_percentage) == 100 and stored.completed_at is not None
    again = service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(*f.positions[0]))
    assert not again.completed and f.db.scalar(select(ReadingProgress)).completed_at is None  # Reading again.
    service.clear_progress(f.db, f.owner, f.bia.id, f.story.id)
    service.clear_progress(f.db, f.owner, f.bia.id, f.story.id)  # Idempotent.
    assert service.get_progress(f.db, f.owner, f.bia.id, f.story.id) is None


def test_foreign_archived_and_missing_profiles_are_404(family):
    f = family
    profiles.archive_profile(f.db, f.owner, f.leo.id, parental=VerifiedForTest())
    for profile_id in (f.foreign.id, f.leo.id, uuid4()):
        for call in (lambda: service.get_progress(f.db, f.owner, profile_id, f.story.id),
                     lambda: service.save_progress(f.db, f.owner, profile_id, f.story.id, write(*f.positions[0])),
                     lambda: service.clear_progress(f.db, f.owner, profile_id, f.story.id)):
            with pytest.raises(HTTPException) as denied:
                call()
            assert denied.value.status_code == 404 and denied.value.detail['code'] == 'reading_profile_not_found'
    assert f.db.scalar(select(func.count()).select_from(ReadingProgress)) == 0


def test_targets_must_be_published_and_consistent(family):
    f = family
    draft, draft_positions = add_story(f.db, 'rascunho', status='draft')
    other, other_positions = add_story(f.db, 'outra-historia')
    with pytest.raises(HTTPException) as unpublished:
        service.save_progress(f.db, f.owner, f.bia.id, draft.id, write(*draft_positions[0]))
    assert unpublished.value.status_code == 404 and unpublished.value.detail['code'] == 'story_not_found'
    for chapter, scene in ((f.positions[0][0], f.positions[2][1]), other_positions[0], (f.positions[0][0], uuid4())):
        with pytest.raises(HTTPException) as mismatch:
            service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(chapter, scene))
        assert mismatch.value.status_code == 422 and mismatch.value.detail['code'] == 'reading_progress_position_invalid'
    with pytest.raises(HTTPException) as early:
        service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(*f.positions[1], completed=True))
    assert early.value.status_code == 422 and early.value.detail['code'] == 'reading_progress_completion_invalid'
    with pytest.raises(ValidationError):
        ProgressWrite(chapter_id=uuid4(), scene_id=uuid4(), mode='cinema')
    with pytest.raises(ValidationError):
        ProgressWrite(chapter_id=uuid4(), scene_id=uuid4(), mode='immersive', completed='yes')
    with pytest.raises(ValidationError):  # The client never sends the percentage.
        ProgressWrite(chapter_id=uuid4(), scene_id=uuid4(), mode='immersive', percentage=100)
    assert f.db.scalar(select(func.count()).select_from(ReadingProgress)) == 0


def test_unpublished_or_reordered_story_on_read(family):
    f = family
    service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(*f.positions[1]))
    f.story.status = 'archived'; f.db.commit()
    assert service.get_progress(f.db, f.owner, f.bia.id, f.story.id) is None
    f.story.status = 'published'; f.db.commit()
    assert service.get_progress(f.db, f.owner, f.bia.id, f.story.id).percentage == 67
    # Reordering keeps the saved page; the percentage follows its new position.
    first, second = (f.db.get(Scene, scene) for _, scene in f.positions[:2])
    first.display_order = 5; f.db.flush()
    second.display_order = 0; f.db.flush()
    first.display_order = 1; f.db.commit()
    assert service.get_progress(f.db, f.owner, f.bia.id, f.story.id).percentage == 33
    # Saved pages cannot be deleted (fk_progress_chapter_scene; the editor answers 409).
    f.db.delete(second)
    with pytest.raises(IntegrityError):
        f.db.commit()
    f.db.rollback()


def test_http_routes_are_private_owner_scoped_and_never_ask_for_the_guardian(family, monkeypatch):
    f = family
    monkeypatch.setattr(auth, 'get_settings', lambda: SimpleNamespace(supabase_url='https://example.supabase.co', supabase_jwt_audience='authenticated', supabase_jwt_secret=SecretStr(SECRET)))
    monkeypatch.setattr(api, 'get_settings', lambda: SimpleNamespace(reading_profiles_enabled=True))
    app.dependency_overrides[get_session] = lambda: f.db
    now = datetime.now(timezone.utc)
    # No session_id: progress still works, because it never needs a guardian grant.
    token = jwt.encode({'sub': f.owner.subject, 'iss': 'https://example.supabase.co/auth/v1', 'aud': 'authenticated', 'iat': now, 'exp': now + timedelta(minutes=5)}, SECRET, algorithm='HS256')
    headers = {'Authorization': 'Bearer ' + token}
    url = f'/api/v1/reading-profiles/{f.bia.id}/progress/{f.story.id}'
    chapter, scene = f.positions[2]
    body = {'chapter_id': str(chapter), 'scene_id': str(scene), 'mode': 'traditional', 'completed': True}
    try:
        with TestClient(app) as client:
            assert client.get(url).status_code == 401
            assert client.put(url, json=body).status_code == 401
            empty = client.get(url, headers=headers)
            assert empty.status_code == 204 and empty.content == b'' and empty.headers['cache-control'] == 'private, no-store'
            saved = client.put(url, headers=headers, json=body)
            assert saved.status_code == 200 and saved.headers['cache-control'] == 'private, no-store'
            assert saved.json()['percentage'] == 100 and saved.json()['completed'] and saved.json()['mode'] == 'traditional'
            loaded = client.get(url, headers=headers)
            assert loaded.status_code == 200 and loaded.json() == saved.json()
            assert client.put(url, headers=headers, json={**body, 'percentage': 5}).status_code == 422
            assert client.put(url, headers=headers, json={**body, 'mode': 'cinema'}).status_code == 422
            foreign = f'/api/v1/reading-profiles/{f.foreign.id}/progress/{f.story.id}'
            assert client.get(foreign, headers=headers).status_code == 404
            assert client.put(foreign, headers=headers, json=body).status_code == 404
            assert client.delete(foreign, headers=headers).status_code == 404
            cleared = client.delete(url, headers=headers)
            assert cleared.status_code == 204 and cleared.headers['cache-control'] == 'private, no-store'
            assert client.get(url, headers=headers).status_code == 204
            monkeypatch.setattr(api, 'get_settings', lambda: SimpleNamespace(reading_profiles_enabled=False))
            off = client.put(url, headers=headers, json=body)
            assert off.status_code == 503 and off.json()['detail']['code'] == 'reading_profiles_not_enabled'
    finally:
        app.dependency_overrides.clear()


# ---------- Continue reading (list) ----------

def test_list_is_per_profile_recent_first_and_skips_unreadable(family):
    f = family
    assert service.list_progress(f.db, f.owner, f.bia.id) == []
    other, other_positions = add_story(f.db, 'outra-historia', chapters=(1, 1))
    hidden, hidden_positions = add_story(f.db, 'vai-sair', chapters=(1,))
    service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(*f.positions[1]))
    service.save_progress(f.db, f.owner, f.bia.id, hidden.id, write(*hidden_positions[0], completed=True))
    service.save_progress(f.db, f.owner, f.bia.id, other.id, write(*other_positions[1], completed=True))
    service.save_progress(f.db, f.owner, f.leo.id, f.story.id, write(*f.positions[0]))
    # Windows clocks may give consecutive saves the same instant; pin distinct times.
    base = datetime(2026, 12, 1, tzinfo=timezone.utc)
    for minutes, story_id in enumerate((f.story.id, hidden.id, other.id)):
        row = f.db.scalar(select(ReadingProgress).where(ReadingProgress.reading_profile_id == f.bia.id, ReadingProgress.story_id == story_id))
        row.last_read_at = base + timedelta(minutes=minutes)
    f.db.commit()
    listed = service.list_progress(f.db, f.owner, f.bia.id)
    assert [item.story_id for item in listed] == [other.id, hidden.id, f.story.id]  # Most recent first.
    assert listed[0].completed and listed[0].percentage == 100 and listed[2].percentage == 67
    assert [item.story_id for item in service.list_progress(f.db, f.owner, f.leo.id)] == [f.story.id]
    hidden.status = 'draft'; f.db.commit()  # Unpublished stories leave the shelf.
    assert hidden.id not in [item.story_id for item in service.list_progress(f.db, f.owner, f.bia.id)]
    # A completed record that is no longer on the last page is ignored, as in the single read.
    added = Scene(chapter_id=other_positions[1][0], display_order=9, narrative_text='Nova cena'); f.db.add(added); f.db.commit()
    assert [item.story_id for item in service.list_progress(f.db, f.owner, f.bia.id)] == [f.story.id]
    for profile_id in (f.foreign.id, uuid4()):
        with pytest.raises(HTTPException) as denied:
            service.list_progress(f.db, f.owner, profile_id)
        assert denied.value.status_code == 404


def test_list_route_is_private_and_owner_scoped(family, monkeypatch):
    f = family
    monkeypatch.setattr(auth, 'get_settings', lambda: SimpleNamespace(supabase_url='https://example.supabase.co', supabase_jwt_audience='authenticated', supabase_jwt_secret=SecretStr(SECRET)))
    monkeypatch.setattr(api, 'get_settings', lambda: SimpleNamespace(reading_profiles_enabled=True))
    app.dependency_overrides[get_session] = lambda: f.db
    now = datetime.now(timezone.utc)
    token = jwt.encode({'sub': f.owner.subject, 'iss': 'https://example.supabase.co/auth/v1', 'aud': 'authenticated', 'iat': now, 'exp': now + timedelta(minutes=5)}, SECRET, algorithm='HS256')
    headers = {'Authorization': 'Bearer ' + token}
    service.save_progress(f.db, f.owner, f.bia.id, f.story.id, write(*f.positions[0]))
    try:
        with TestClient(app) as client:
            assert client.get(f'/api/v1/reading-profiles/{f.bia.id}/progress').status_code == 401
            listed = client.get(f'/api/v1/reading-profiles/{f.bia.id}/progress', headers=headers)
            assert listed.status_code == 200 and listed.headers['cache-control'] == 'private, no-store'
            assert [item['story_id'] for item in listed.json()] == [str(f.story.id)] and listed.json()[0]['percentage'] == 33
            assert client.get(f'/api/v1/reading-profiles/{f.foreign.id}/progress', headers=headers).status_code == 404
    finally:
        app.dependency_overrides.clear()


# ---------- Migration 0008 ----------

def migration():
    spec = spec_from_file_location('progress_revision', ROOT / 'alembic/versions/0008_reading_progress_mode.py')
    value = module_from_spec(spec); spec.loader.exec_module(value)
    return value


def test_revision_only_adds_the_mode_column():
    module = migration()
    assert module.down_revision == '0007_parental_grants' and len(module.revision) <= 32
    output = io.StringIO()
    context = MigrationContext.configure(url='postgresql+psycopg://', opts={'as_sql': True, 'output_buffer': output})
    with Operations.context(context): module.upgrade()
    sql = output.getvalue()
    assert "ALTER TABLE reading_progress ADD COLUMN reader_mode VARCHAR(20) DEFAULT 'immersive' NOT NULL" in sql
    assert 'ck_progress_reader_mode' in sql
    for forbidden in ('DROP ', 'DELETE FROM', 'UPDATE ', 'GRANT ', 'DISABLE ROW LEVEL SECURITY', 'CREATE POLICY'):
        assert forbidden not in sql
    reviewed = (ROOT.parent / 'docs/migrations/0008_reading_progress_mode.sql').read_text(encoding='utf-8')
    assert 'ADD COLUMN reader_mode' in reviewed and "UPDATE alembic_version SET version_num='0008_reading_progress_mode'" in reviewed


def test_real_postgres_0008_keeps_rows_closed_and_checks_mode(database):
    engine, url, _, _ = database
    upgrade(url, '0007_parental_grants')
    with Session(engine, expire_on_commit=False) as db:
        user = User(auth_provider_subject=str(uuid4()), display_name='Responsável de teste'); db.add(user); db.flush()
        profile = ReadingProfile(user_id=user.id, display_name='Bia'); db.add(profile)
        story = Story(slug='pg-teste', title='Somente teste', synopsis='', description='', status='published'); db.add(story)
        db.commit()
        # Row written by 0007 code, before the column exists.
        db.execute(text('INSERT INTO reading_progress (id, reading_profile_id, story_id) VALUES (:i, :p, :s)'),
                   {'i': uuid4(), 'p': profile.id, 's': story.id}); db.commit()
    upgrade(url, 'head')
    with engine.begin() as c:
        assert revision(c) == '0008_reading_progress_mode'
        assert c.execute(text('SELECT reader_mode FROM reading_progress')).scalar_one() == 'immersive'
        assert c.execute(text('SELECT relrowsecurity AND NOT relforcerowsecurity FROM pg_class WHERE oid=to_regclass(:t)'), {'t': 'public.reading_progress'}).scalar_one()
        for role in ('anon', 'authenticated'):
            assert not c.execute(text("SELECT has_table_privilege(:r,to_regclass(:t),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(:r,to_regclass(:t),'SELECT,INSERT,UPDATE,REFERENCES')"), {'r': role, 't': 'public.reading_progress'}).scalar_one()
    with Session(engine) as db:
        with pytest.raises(IntegrityError):
            db.execute(text("UPDATE reading_progress SET reader_mode='cinema'"))
