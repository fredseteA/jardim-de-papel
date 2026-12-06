from typing import Annotated
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session
from app.core.auth import verify_access_token
from app.core.config import get_settings
from app.core.database import get_session
from app.core.parental import ParentalVerifier
from app.modules.parental.authority import SessionAuthority
from app.modules.parental.dependencies import get_session_authority
from app.modules.parental.service import DatabaseParentalVerifier
from app.modules.reading_profiles.catalog import AVATARS
from app.modules.reading_profiles.schemas import AvatarOut, ProfileCreate, ProfileOut, ProfileStatus, ProfileUpdate
from app.modules.reading_profiles.security import FamilyOwner, resolve_owner
from app.modules.reading_profiles import service
from app.modules.reading_progress import service as progress
from app.modules.reading_progress.schemas import ProgressOut, ProgressWrite


def profiles_enabled():
    if not get_settings().reading_profiles_enabled:
        raise HTTPException(503, detail={'code': 'reading_profiles_not_enabled', 'message': 'Os perfis de leitura ainda não estão habilitados.'})


router = APIRouter(prefix='/api/v1/reading-profiles', tags=['reading-profiles'],
                   dependencies=[Depends(verify_access_token), Depends(profiles_enabled)])
DB = Annotated[Session, Depends(get_session)]
Identity = Annotated[dict, Depends(verify_access_token)]


def family_owner(identity: Identity, session: DB) -> FamilyOwner:
    return resolve_owner(session, identity)


Owner = Annotated[FamilyOwner, Depends(family_owner)]
Authority = Annotated[SessionAuthority, Depends(get_session_authority)]


def parental_verifier(owner: Owner, session: DB, authority: Authority) -> ParentalVerifier:
    # Same DB session as the change: the grant stays locked until it commits.
    return DatabaseParentalVerifier(session, owner, authority)


Parental = Annotated[ParentalVerifier, Depends(parental_verifier)]


def private(response: Response) -> None:
    response.headers['Cache-Control'] = 'private, no-store'


@router.get('', response_model=list[ProfileOut])
def profiles(owner: Owner, session: DB, response: Response, status: ProfileStatus = 'active'):
    private(response)
    return service.list_profiles(session, owner, status)


@router.get('/avatars', response_model=list[AvatarOut])
def avatars(owner: Owner, response: Response):
    private(response)
    return [{'key': key, 'label': label} for key, label in AVATARS]


@router.get('/{profile_id}', response_model=ProfileOut)
def profile(profile_id: UUID, owner: Owner, session: DB, response: Response):
    private(response)
    return service.profile_out(service.owned_profile(session, owner, profile_id))


# Writes require a server-held guardian grant: /api/v1/account/parental.
@router.post('', response_model=ProfileOut, status_code=201)
def create_profile(payload: ProfileCreate, owner: Owner, session: DB, parental: Parental, response: Response):
    private(response)
    return service.create_profile(session, owner, payload, parental=parental)


@router.patch('/{profile_id}', response_model=ProfileOut)
def update_profile(profile_id: UUID, payload: ProfileUpdate, owner: Owner, session: DB, parental: Parental, response: Response):
    private(response)
    return service.update_profile(session, owner, profile_id, payload, parental=parental)


@router.post('/{profile_id}/archive', response_model=ProfileOut)
def archive_profile(profile_id: UUID, owner: Owner, session: DB, parental: Parental, response: Response):
    private(response)
    return service.archive_profile(session, owner, profile_id, parental=parental)


@router.post('/{profile_id}/restore', response_model=ProfileOut)
def restore_profile(profile_id: UUID, owner: Owner, session: DB, parental: Parental, response: Response):
    private(response)
    return service.restore_profile(session, owner, profile_id, parental=parental)


# Progress (LEI-14): an active profile of the account is enough; no guardian grant.
def no_content() -> Response:
    return Response(status_code=204, headers={'Cache-Control': 'private, no-store'})


@router.get('/{profile_id}/progress', response_model=list[ProgressOut])
def profile_progress(profile_id: UUID, owner: Owner, session: DB, response: Response):
    """Continue reading: the profile's progress in every published story, most recent first (up to 50)."""
    private(response)
    return progress.list_progress(session, owner, profile_id)


@router.get('/{profile_id}/progress/{story_id}', response_model=ProgressOut, responses={204: {'description': 'Sem progresso salvo.'}})
def story_progress(profile_id: UUID, story_id: UUID, owner: Owner, session: DB, response: Response):
    private(response)
    result = progress.get_progress(session, owner, profile_id, story_id)
    return no_content() if result is None else result


@router.put('/{profile_id}/progress/{story_id}', response_model=ProgressOut)
def save_story_progress(profile_id: UUID, story_id: UUID, payload: ProgressWrite, owner: Owner, session: DB, response: Response):
    private(response)
    return progress.save_progress(session, owner, profile_id, story_id, payload)


@router.delete('/{profile_id}/progress/{story_id}', status_code=204)
def clear_story_progress(profile_id: UUID, story_id: UUID, owner: Owner, session: DB):
    progress.clear_progress(session, owner, profile_id, story_id)
    return no_content()
