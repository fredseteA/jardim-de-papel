"""Owner-scoped domain operations. HTTP mutations receive DatabaseParentalVerifier;
the default stays BLOCKED_PARENTAL_VERIFIER, so a caller that forgets it fails closed."""
from datetime import datetime, timezone
from uuid import UUID
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from app.core.parental import BLOCKED_PARENTAL_VERIFIER, ParentalVerifier
from app.models import ReadingProfile
from app.modules.reading_profiles.schemas import ProfileCreate, ProfileOut, ProfileStatus, ProfileUpdate, ReadingPreferences
from app.modules.reading_profiles.security import FamilyOwner


def unavailable(error: SQLAlchemyError) -> HTTPException:
    missing = getattr(getattr(error, 'orig', None), 'sqlstate', None) in ('42703', '42P01')
    return HTTPException(503, detail={
        'code': 'reading_profiles_schema_not_ready' if missing else 'reading_profiles_unavailable',
        'message': 'Os perfis de leitura estão temporariamente indisponíveis.',
    })


def profile_out(profile: ReadingProfile) -> ProfileOut:
    try:
        return ProfileOut.model_validate(profile)
    except ValidationError:
        raise HTTPException(503, detail={'code': 'reading_profiles_invalid_data', 'message': 'Não foi possível carregar este perfil.'}) from None


def owned_profile(session: Session, owner: FamilyOwner, profile_id: UUID, *, archived: bool = False, lock: bool = False) -> ReadingProfile:
    statement = select(ReadingProfile).where(ReadingProfile.id == profile_id, ReadingProfile.user_id == owner.account_id)
    if not archived:
        statement = statement.where(ReadingProfile.archived_at.is_(None))
    if lock:
        statement = statement.with_for_update()
    try:
        profile = session.scalar(statement)
    except SQLAlchemyError as error:
        session.rollback()
        raise unavailable(error) from None
    if profile is None:
        # Same response for foreign, missing or archived profiles on normal reads.
        raise HTTPException(404, detail={'code': 'reading_profile_not_found', 'message': 'Perfil não encontrado.'})
    return profile


def list_profiles(session: Session, owner: FamilyOwner, status: ProfileStatus = 'active') -> list[ProfileOut]:
    statement = select(ReadingProfile).where(ReadingProfile.user_id == owner.account_id)
    if status == 'active':
        statement = statement.where(ReadingProfile.archived_at.is_(None))
    elif status == 'archived':
        statement = statement.where(ReadingProfile.archived_at.is_not(None))
    try:
        profiles = session.scalars(statement.order_by(ReadingProfile.created_at, ReadingProfile.id)).all()
        return [profile_out(profile) for profile in profiles]
    except SQLAlchemyError as error:
        session.rollback()
        raise unavailable(error) from None


def commit_profile(session: Session, profile: ReadingProfile) -> ProfileOut:
    try:
        session.flush()
        result = profile_out(profile)
        session.commit()
        return result
    except IntegrityError:
        session.rollback()
        raise HTTPException(409, detail={'code': 'reading_profile_conflict', 'message': 'Não foi possível concluir. Verifique se já existe um perfil adulto ativo.'}) from None
    except SQLAlchemyError as error:
        session.rollback()
        raise unavailable(error) from None
    except HTTPException:
        session.rollback()
        raise


def create_profile(session: Session, owner: FamilyOwner, payload: ProfileCreate, *, parental: ParentalVerifier = BLOCKED_PARENTAL_VERIFIER) -> ProfileOut:
    parental.require_verified(owner.subject, owner.session_id, 'profiles:create')
    profile = ReadingProfile(user_id=owner.account_id, **payload.model_dump(mode='json'))
    session.add(profile)
    return commit_profile(session, profile)


def update_profile(session: Session, owner: FamilyOwner, profile_id: UUID, payload: ProfileUpdate, *, parental: ParentalVerifier = BLOCKED_PARENTAL_VERIFIER) -> ProfileOut:
    parental.require_verified(owner.subject, owner.session_id, 'profiles:update')
    profile = owned_profile(session, owner, profile_id, lock=True)
    changes = payload.model_dump(mode='json', exclude_unset=True)
    preference_changes = changes.pop('preferences', None)
    for key, value in changes.items():
        setattr(profile, key, value)
    if preference_changes is not None:
        preferences = profile_out(profile).preferences.model_dump()
        preferences.update(preference_changes)
        profile.preferences = ReadingPreferences.model_validate(preferences).model_dump(mode='json')
    return commit_profile(session, profile)


def archive_profile(session: Session, owner: FamilyOwner, profile_id: UUID, *, parental: ParentalVerifier = BLOCKED_PARENTAL_VERIFIER) -> ProfileOut:
    parental.require_verified(owner.subject, owner.session_id, 'profiles:archive')
    profile = owned_profile(session, owner, profile_id, archived=True, lock=True)
    if profile.archived_at is None:
        profile.archived_at = datetime.now(timezone.utc)
    return commit_profile(session, profile)


def restore_profile(session: Session, owner: FamilyOwner, profile_id: UUID, *, parental: ParentalVerifier = BLOCKED_PARENTAL_VERIFIER) -> ProfileOut:
    parental.require_verified(owner.subject, owner.session_id, 'profiles:restore')
    profile = owned_profile(session, owner, profile_id, archived=True, lock=True)
    profile.archived_at = None
    return commit_profile(session, profile)
