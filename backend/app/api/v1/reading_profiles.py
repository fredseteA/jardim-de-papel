from typing import Annotated
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session
from app.core.auth import verify_access_token
from app.core.config import get_settings
from app.core.database import get_session
from app.modules.reading_profiles.catalog import AVATARS
from app.modules.reading_profiles.schemas import AvatarOut, ProfileOut, ProfileStatus
from app.modules.reading_profiles.security import FamilyOwner, resolve_owner
from app.modules.reading_profiles import service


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


@router.get('', response_model=list[ProfileOut])
def profiles(owner: Owner, session: DB, response: Response, status: ProfileStatus = 'active'):
    response.headers['Cache-Control'] = 'private, no-store'
    return service.list_profiles(session, owner, status)


@router.get('/avatars', response_model=list[AvatarOut])
def avatars(owner: Owner, response: Response):
    response.headers['Cache-Control'] = 'private, no-store'
    return [{'key': key, 'label': label} for key, label in AVATARS]


@router.get('/{profile_id}', response_model=ProfileOut)
def profile(profile_id: UUID, owner: Owner, session: DB, response: Response):
    response.headers['Cache-Control'] = 'private, no-store'
    return service.profile_out(service.owned_profile(session, owner, profile_id))


# No POST/PATCH/DELETE: writes await a real parental verifier in Blocks 2.4/2.5.
