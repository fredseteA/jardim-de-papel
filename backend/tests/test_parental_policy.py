from dataclasses import replace
from datetime import datetime, timedelta, timezone
from uuid import uuid4
import pytest
from fastapi import HTTPException
from app.core.parental import BLOCKED_PARENTAL_VERIFIER
from app.core.parental_policy import StoredParentalGrant, VerifiedParentalSession, require_parental_grant

NOW = datetime(2026, 11, 5, 12, tzinfo=timezone.utc)


@pytest.fixture
def proof():
    session = VerifiedParentalSession(uuid4(), uuid4(), uuid4(), True, 2)
    grant = StoredParentalGrant(session.account_id, session.subject, session.session_id,
        NOW-timedelta(seconds=5), NOW+timedelta(minutes=4), NOW-timedelta(seconds=10),
        frozenset({'profiles:create'}), 2)
    return session, grant


def test_recent_scoped_server_grant(proof):
    session, grant = proof
    require_parental_grant(session, grant, 'profiles:create', now=NOW)


@pytest.mark.parametrize('change', [
    {'expires_at': NOW}, {'expires_at': NOW-timedelta(seconds=1)},
    {'expires_at': NOW+timedelta(minutes=6)}, {'revoked': True},
    {'account_id': uuid4()}, {'subject': uuid4()}, {'session_id': uuid4()},
    {'revocation_version': 1}, {'scopes': frozenset({'account:update'})},
    {'issued_at': NOW+timedelta(seconds=1)},
    {'password_verified_at': NOW-timedelta(hours=24)},
    {'issued_at': NOW.replace(tzinfo=None)},
])
def test_rejects_expired_replayed_foreign_or_invalid_grant(proof, change):
    session, grant = proof
    with pytest.raises(HTTPException) as error:
        require_parental_grant(session, replace(grant, **change), 'profiles:create', now=NOW)
    assert error.value.status_code == 403
    assert error.value.detail['code'] == 'parental_verification_required'


@pytest.mark.parametrize('change', [{'live': False}, {'session_id': uuid4()}, {'revocation_version': 3}, {'account_id': uuid4()}])
def test_logout_session_switch_device_or_revocation_invalidates(proof, change):
    session, grant = proof
    with pytest.raises(HTTPException):
        require_parental_grant(replace(session, **change), grant, 'profiles:create', now=NOW)


def test_refresh_same_session_does_not_extend_expiration(proof):
    session, grant = proof
    with pytest.raises(HTTPException):
        require_parental_grant(session, grant, 'profiles:create', now=grant.expires_at)


def test_missing_grant_or_production_wiring_stays_blocked(proof):
    session, _ = proof
    with pytest.raises(HTTPException):
        require_parental_grant(session, None, 'profiles:create', now=NOW)
    with pytest.raises(HTTPException):
        BLOCKED_PARENTAL_VERIFIER.require_verified(str(session.subject), session.session_id, 'profiles:create')
