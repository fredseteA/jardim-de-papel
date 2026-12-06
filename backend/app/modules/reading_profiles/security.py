from dataclasses import dataclass
from uuid import UUID
from sqlalchemy.orm import Session
from app.modules.accounts.service import get_account


@dataclass(frozen=True)
class FamilyOwner:
    account_id: UUID
    subject: str
    session_id: UUID | None


def resolve_owner(session: Session, verified_claims: dict) -> FamilyOwner:
    """Call only after verify_access_token, never with a client payload."""
    account = get_account(session, verified_claims['sub'])
    try:
        session_id = UUID(verified_claims['session_id'])
    except (KeyError, ValueError, TypeError, AttributeError):
        session_id = None  # Reads need identity; future parental writes need a verified session.
    return FamilyOwner(account.id, str(UUID(verified_claims['sub'])), session_id)
