"""Pure acceptance policy for future server-held grants, NOT an unlock service.

Inputs must come from verified JWT identity and authoritative server records.
Never deserialize these records from a request or use a client 'session_alive'.
Production remains wired to BLOCKED_PARENTAL_VERIFIER until issuance, atomic
revocation and live Supabase session checks are implemented and tested.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal
from uuid import UUID
from fastapi import HTTPException

SensitiveAction = Literal[
    'profiles:create', 'profiles:update', 'profiles:archive', 'profiles:restore',
    'family:settings', 'account:update',
]
MAX_GRANT_AGE = timedelta(minutes=5)


@dataclass(frozen=True)
class VerifiedParentalSession:
    account_id: UUID
    subject: UUID
    session_id: UUID
    # Authoritative checks for auth.sessions + server revocation registry.
    live: bool
    revocation_version: int


@dataclass(frozen=True)
class StoredParentalGrant:
    account_id: UUID
    subject: UUID
    session_id: UUID
    issued_at: datetime
    expires_at: datetime
    password_verified_at: datetime
    scopes: frozenset[SensitiveAction]
    revocation_version: int
    revoked: bool = False


def require_parental_grant(
    session: VerifiedParentalSession,
    grant: StoredParentalGrant | None,
    action: SensitiveAction,
    *, now: datetime,
) -> None:
    """Fail closed on absent/expired/revoked, other identity/session or scope."""
    dates = [now] if grant is None else [now, grant.issued_at, grant.expires_at, grant.password_verified_at]
    aware = all(value.tzinfo is not None and value.utcoffset() is not None for value in dates)
    valid = aware and grant is not None and (
        session.live and not grant.revoked
        and session.account_id == grant.account_id
        and session.subject == grant.subject
        and session.session_id == grant.session_id
        and session.revocation_version == grant.revocation_version
        and action in grant.scopes
        and grant.password_verified_at <= grant.issued_at <= now < grant.expires_at
        and grant.expires_at - grant.password_verified_at <= MAX_GRANT_AGE
    )
    if not valid:
        raise HTTPException(403, detail={
            'code': 'parental_verification_required',
            'message': 'Confirme novamente a identidade do responsável para continuar.',
        })
