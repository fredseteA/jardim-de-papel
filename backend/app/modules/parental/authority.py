"""Authoritative liveness of the Supabase session named by the verified JWT."""
from typing import Protocol
from uuid import UUID
from sqlalchemy import text
from sqlalchemy.orm import Session


class SessionAuthority(Protocol):
    def is_live(self, db: Session, subject: UUID, session_id: UUID) -> bool: ...


class SupabaseSessionAuthority:
    """Reads auth.sessions with the backend role. A JWT alone is not proof the
    session still exists: logout or revocation deletes the row before the JWT expires.
    Database errors propagate as SQLAlchemyError and must fail closed (503)."""

    STATEMENT = text(
        'SELECT EXISTS (SELECT 1 FROM auth.sessions WHERE id = :session_id AND user_id = :subject '
        'AND (not_after IS NULL OR not_after > now()))'
    )

    def is_live(self, db: Session, subject: UUID, session_id: UUID) -> bool:
        return bool(db.scalar(self.STATEMENT, {'session_id': session_id, 'subject': subject}))
