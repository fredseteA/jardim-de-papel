from typing import Annotated
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.core.auth import verify_access_token
from app.core.database import get_session
from app.modules.accounts.schemas import AccountOut, BootstrapAccount, UpdateAccount
from app.modules.accounts.service import bootstrap_account, get_account, update_account

router = APIRouter(prefix='/api/v1/account', tags=['account'])
Identity = Annotated[dict, Depends(verify_access_token)]
DB = Annotated[Session, Depends(get_session)]


@router.post('/bootstrap', response_model=AccountOut)
def bootstrap(payload: BootstrapAccount, identity: Identity, session: DB):
    return bootstrap_account(session, identity['sub'], payload.display_name)


@router.get('/me', response_model=AccountOut)
def me(identity: Identity, session: DB):
    return get_account(session, identity['sub'])


@router.patch('/me', response_model=AccountOut)
def update_me(payload: UpdateAccount, identity: Identity, session: DB):
    return update_account(session, identity['sub'], payload.display_name)
