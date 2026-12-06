"""Administrative database authorization over shared Supabase identity."""
from fastapi import Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, load_only
from app.core.auth import verify_access_token
from app.core.database import get_session
from app.models.content import User


def require_admin(claims: dict = Depends(verify_access_token), session: Session = Depends(get_session)) -> dict:
    # Authorization must not depend on optional account metadata columns.
    user = session.scalar(select(User).options(load_only(User.id, User.role)).where(User.auth_provider_subject == claims['sub']))
    if user is None or user.role != 'admin':
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Acesso não autorizado')
    return {'id': str(user.id), 'email': claims.get('email') if isinstance(claims.get('email'), str) else None, 'role': 'admin'}
