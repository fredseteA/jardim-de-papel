"""Guardian confirmation for profile changes. Gated by the reading-profiles flag."""
from typing import Annotated
from uuid import UUID
from fastapi import APIRouter, Depends, Response
from app.api.v1.reading_profiles import DB, Owner, private, profiles_enabled
from app.core.auth import verify_access_token
from app.modules.parental import service
from app.modules.parental.authority import SessionAuthority
from app.modules.parental.dependencies import get_password_prover, get_session_authority
from app.modules.parental.prover import PasswordProver
from app.modules.parental.schemas import ChallengeCreate, ChallengeOut, ChallengeVerify, GrantOut

router = APIRouter(prefix='/api/v1/account/parental', tags=['parental'],
                   dependencies=[Depends(verify_access_token), Depends(profiles_enabled)])
Authority = Annotated[SessionAuthority, Depends(get_session_authority)]
Prover = Annotated[PasswordProver, Depends(get_password_prover)]


@router.post('/challenges', response_model=ChallengeOut, status_code=201)
def create_challenge(payload: ChallengeCreate, owner: Owner, session: DB, authority: Authority, response: Response):
    private(response)
    return service.create_challenge(session, owner, payload.scopes, authority=authority)


@router.post('/challenges/{challenge_id}/verify', response_model=GrantOut)
def verify_challenge(challenge_id: UUID, payload: ChallengeVerify, owner: Owner, session: DB,
                     authority: Authority, prover: Prover, response: Response):
    private(response)
    return service.verify_challenge(session, owner, challenge_id, payload.password.get_secret_value(),
                                    authority=authority, prover=prover)


@router.delete('/authorization', status_code=204)
def revoke_authorization(owner: Owner, session: DB, response: Response):
    private(response)
    service.revoke_authorization(session, owner)
    response.status_code = 204
    return None
