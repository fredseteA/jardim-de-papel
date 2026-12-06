"""Progress of one active profile of the authenticated account in one published story.

Reading progress is not a family-management action, so it never asks for the
guardian's confirmation: an active, owned profile is enough (see
docs/family-parental-authorization.md). The last write wins.
"""
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from app.models import Chapter, ReadingProgress, Scene, Story
from app.modules.reading_profiles.security import FamilyOwner
from app.modules.reading_profiles.service import owned_profile
from app.modules.reading_progress.schemas import ProgressOut, ProgressWrite

Position = tuple[UUID, UUID]


def unavailable(error: SQLAlchemyError) -> HTTPException:
    missing = getattr(getattr(error, 'orig', None), 'sqlstate', None) in ('42703', '42P01')
    return HTTPException(503, detail={
        'code': 'reading_progress_schema_not_ready' if missing else 'reading_progress_unavailable',
        'message': 'O progresso de leitura está temporariamente indisponível.',
    })


def invalid(code: str, message: str) -> HTTPException:
    return HTTPException(422, detail={'code': code, 'message': message})


def percentage(index: int, total: int) -> int:
    # Same rule as the reader (Math.round of the position), half rounded up.
    return int((Decimal(index + 1) * 100 / Decimal(total)).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def story_positions(session: Session, story_id: UUID) -> list[Position] | None:
    """Reading order of a published story, or None when it is not published."""
    if session.scalar(select(Story.id).where(Story.id == story_id, Story.status == 'published')) is None:
        return None
    rows = session.execute(
        select(Chapter.id, Scene.id).join(Scene, Scene.chapter_id == Chapter.id)
        .where(Chapter.story_id == story_id)
        .order_by(Chapter.display_order, Chapter.id, Scene.display_order, Scene.id)
    ).all()
    return [(chapter_id, scene_id) for chapter_id, scene_id in rows]


def progress_out(row: ReadingProgress, positions: list[Position]) -> ProgressOut | None:
    """Positions removed by later editing are ignored, as the reader already does locally."""
    if row.chapter_id is None or row.scene_id is None:
        return None
    try:
        index = positions.index((row.chapter_id, row.scene_id))
    except ValueError:
        return None
    completed = row.completed_at is not None
    if completed and index != len(positions) - 1:
        return None
    last_read_at = row.last_read_at or row.updated_at
    if last_read_at.tzinfo is None:  # SQLite drops the zone; PostgreSQL keeps TIMESTAMPTZ.
        last_read_at = last_read_at.replace(tzinfo=timezone.utc)
    return ProgressOut(story_id=row.story_id, chapter_id=row.chapter_id, scene_id=row.scene_id, mode=row.reader_mode,
                       percentage=percentage(index, len(positions)), completed=completed, last_read_at=last_read_at)


def find(session: Session, profile_id: UUID, story_id: UUID, *, lock: bool = False) -> ReadingProgress | None:
    statement = select(ReadingProgress).where(ReadingProgress.reading_profile_id == profile_id, ReadingProgress.story_id == story_id)
    return session.scalar(statement.with_for_update() if lock else statement)


def get_progress(session: Session, owner: FamilyOwner, profile_id: UUID, story_id: UUID) -> ProgressOut | None:
    profile = owned_profile(session, owner, profile_id)
    try:
        positions = story_positions(session, story_id)
        row = find(session, profile.id, story_id) if positions else None
        return progress_out(row, positions) if row else None
    except SQLAlchemyError as error:
        session.rollback()
        raise unavailable(error) from None


LIST_LIMIT = 50


def list_progress(session: Session, owner: FamilyOwner, profile_id: UUID) -> list[ProgressOut]:
    """Most recent first, published stories only; positions invalidated by editing are skipped."""
    profile = owned_profile(session, owner, profile_id)
    try:
        rows = session.scalars(
            select(ReadingProgress).join(Story, Story.id == ReadingProgress.story_id)
            .where(ReadingProgress.reading_profile_id == profile.id, Story.status == 'published')
            .order_by(func.coalesce(ReadingProgress.last_read_at, ReadingProgress.updated_at).desc(), ReadingProgress.id)
            .limit(LIST_LIMIT)
        ).all()
        if not rows:
            return []
        # One query for the reading order of every listed story.
        layout: dict[UUID, list[Position]] = {row.story_id: [] for row in rows}
        for story_id, chapter_id, scene_id in session.execute(
            select(Chapter.story_id, Chapter.id, Scene.id).join(Scene, Scene.chapter_id == Chapter.id)
            .where(Chapter.story_id.in_(list(layout)))
            .order_by(Chapter.story_id, Chapter.display_order, Chapter.id, Scene.display_order, Scene.id)
        ).all():
            layout[story_id].append((chapter_id, scene_id))
    except SQLAlchemyError as error:
        session.rollback()
        raise unavailable(error) from None
    return [item for row in rows if (item := progress_out(row, layout[row.story_id])) is not None]


def save_progress(session: Session, owner: FamilyOwner, profile_id: UUID, story_id: UUID, payload: ProgressWrite) -> ProgressOut:
    profile = owned_profile(session, owner, profile_id)
    try:
        positions = story_positions(session, story_id)
    except SQLAlchemyError as error:
        session.rollback()
        raise unavailable(error) from None
    if positions is None:
        raise HTTPException(404, detail={'code': 'story_not_found', 'message': 'História não encontrada.'})
    try:
        index = positions.index((payload.chapter_id, payload.scene_id))
    except ValueError:
        raise invalid('reading_progress_position_invalid', 'Esta página não faz parte da história.') from None
    if payload.completed and index != len(positions) - 1:
        raise invalid('reading_progress_completion_invalid', 'A história só termina na última página.')
    # Two first saves may race on uq_progress_profile_story: the second retries as an update.
    for attempt in range(2):
        try:
            now = datetime.now(timezone.utc)
            row = find(session, profile.id, story_id, lock=True)
            if row is None:
                row = ReadingProgress(reading_profile_id=profile.id, story_id=story_id)
                session.add(row)
            row.chapter_id, row.scene_id = payload.chapter_id, payload.scene_id
            row.reader_mode = payload.mode
            row.completion_percentage = percentage(index, len(positions))
            row.completed_at = (row.completed_at or now) if payload.completed else None
            row.last_read_at = now
            session.flush()
            result = progress_out(row, positions)
            session.commit()
            return result
        except IntegrityError:
            session.rollback()
            if attempt:
                raise HTTPException(409, detail={'code': 'reading_progress_conflict', 'message': 'Não foi possível salvar o progresso agora.'}) from None
        except SQLAlchemyError as error:
            session.rollback()
            raise unavailable(error) from None


def clear_progress(session: Session, owner: FamilyOwner, profile_id: UUID, story_id: UUID) -> None:
    profile = owned_profile(session, owner, profile_id)
    try:
        session.execute(delete(ReadingProgress).where(ReadingProgress.reading_profile_id == profile.id, ReadingProgress.story_id == story_id))
        session.commit()
    except SQLAlchemyError as error:
        session.rollback()
        raise unavailable(error) from None
