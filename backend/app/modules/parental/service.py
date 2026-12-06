"""Challenge, verification, revocation and the real ParentalVerifier.

The grant is bound to the Supabase session of the verified JWT (session_id) and
holds no bearer token of its own: without a BFF, anyone holding the JWT would
also hold such a token. Every decision fails closed.
"""
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from uuid import UUID
from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from app.core.parental import ParentalAction
from app.core.parental_policy import MAX_GRANT_AGE, StoredParentalGrant, VerifiedParentalSession, require_parental_grant
from app.models import ParentalChallenge, ParentalGrant, User
from app.modules.parental import errors
from app.modules.parental.authority import SessionAuthority
from app.modules.parental.prover import AuthorityUnavailable, PasswordProver
from app.modules.parental.schemas import ChallengeOut, GrantOut
from app.modules.reading_profiles.security import FamilyOwner

CHALLENGE_TTL = timedelta(minutes=2)
FAILURE_WINDOW = timedelta(minutes=errors.FAILURE_WINDOW_MINUTES)
MAX_FAILURES = 5
# Bounds table growth from repeated challenge requests; generous for real use.
MAX_CHALLENGES_PER_WINDOW = 30
Clock = Callable[[], datetime]


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def as_utc(value: datetime) -> datetime:
    # PostgreSQL TIMESTAMPTZ is always aware; SQLite (tests) drops the offset.
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def bound_session(owner: FamilyOwner) -> tuple[UUID, UUID]:
    if owner.session_id is None:
        raise errors.verification_required()
    return UUID(owner.subject), owner.session_id


def recent_failures(db: Session, owner: FamilyOwner, now: datetime) -> int:
    return db.scalar(select(func.count()).select_from(ParentalChallenge).where(
        ParentalChallenge.account_id == owner.account_id,
        ParentalChallenge.succeeded.is_(False),
        ParentalChallenge.consumed_at > now - FAILURE_WINDOW,
    )) or 0


def create_challenge(db: Session, owner: FamilyOwner, scopes: list[str], *, authority: SessionAuthority, now: Clock = utcnow) -> ChallengeOut:
    subject, session_id = bound_session(owner)
    scopes = sorted(set(scopes))
    current = now()
    try:
        if recent_failures(db, owner, current) >= MAX_FAILURES:
            raise errors.too_many_attempts()
        created = db.scalar(select(func.count()).select_from(ParentalChallenge).where(
            ParentalChallenge.account_id == owner.account_id,
            ParentalChallenge.created_at >= current - FAILURE_WINDOW,
        )) or 0
        if created >= MAX_CHALLENGES_PER_WINDOW:
            raise errors.too_many_attempts()
        if not authority.is_live(db, subject, session_id):
            raise errors.session_ended()
        challenge = ParentalChallenge(account_id=owner.account_id, subject=subject, session_id=session_id,
                                      scopes=list(scopes), created_at=current, expires_at=current + CHALLENGE_TTL)
        db.add(challenge)
        db.commit()
        return ChallengeOut(id=challenge.id, scopes=scopes, expires_at=current + CHALLENGE_TTL)
    except HTTPException:
        db.rollback()
        raise
    except SQLAlchemyError:
        db.rollback()
        raise errors.unavailable() from None


def verify_challenge(db: Session, owner: FamilyOwner, challenge_id: UUID, password: str, *,
                     authority: SessionAuthority, prover: PasswordProver, now: Clock = utcnow) -> GrantOut:
    subject, session_id = bound_session(owner)
    try:
        # Serializes every verification of this account: the failure count below
        # cannot be raced by parallel requests, and a challenge is consumed once.
        db.execute(select(User.id).where(User.id == owner.account_id).with_for_update())
        current = now()
        if recent_failures(db, owner, current) >= MAX_FAILURES:
            db.commit()
            raise errors.too_many_attempts()
        consumed = db.execute(
            update(ParentalChallenge)
            .where(ParentalChallenge.id == challenge_id, ParentalChallenge.account_id == owner.account_id,
                   ParentalChallenge.subject == subject, ParentalChallenge.session_id == session_id,
                   ParentalChallenge.consumed_at.is_(None), ParentalChallenge.expires_at > current)
            .values(consumed_at=current)
            .returning(ParentalChallenge.scopes)
            .execution_options(synchronize_session=False)
        ).first()
        if consumed is None:
            db.rollback()
            raise errors.challenge_invalid()
        scopes = sorted(consumed.scopes)
        mark = update(ParentalChallenge).where(ParentalChallenge.id == challenge_id).execution_options(synchronize_session=False)
        try:
            accepted = prover.verify_password(subject, password)
        except AuthorityUnavailable:
            db.commit()  # Stays consumed; succeeded NULL does not count as a failure.
            raise errors.unavailable() from None
        if not accepted:
            db.execute(mark.values(succeeded=False))
            db.commit()
            raise errors.password_rejected()
        verified_at = now()
        if not authority.is_live(db, subject, session_id):
            db.commit()
            raise errors.session_ended()
        db.execute(mark.values(succeeded=True))
        # One active grant per session: a new proof replaces older scopes.
        db.execute(update(ParentalGrant).where(
            ParentalGrant.account_id == owner.account_id, ParentalGrant.session_id == session_id,
            ParentalGrant.revoked_at.is_(None),
        ).values(revoked_at=verified_at).execution_options(synchronize_session=False))
        expires_at = verified_at + MAX_GRANT_AGE
        db.add(ParentalGrant(account_id=owner.account_id, subject=subject, session_id=session_id, scopes=scopes,
                             password_verified_at=verified_at, issued_at=verified_at, expires_at=expires_at))
        db.commit()
        return GrantOut(scopes=scopes, expires_at=expires_at)
    except HTTPException:
        raise
    except SQLAlchemyError:
        db.rollback()
        raise errors.unavailable() from None


def revoke_authorization(db: Session, owner: FamilyOwner, *, now: Clock = utcnow) -> None:
    if owner.session_id is None:
        return
    try:
        db.execute(update(ParentalGrant).where(
            ParentalGrant.account_id == owner.account_id, ParentalGrant.session_id == owner.session_id,
            ParentalGrant.revoked_at.is_(None),
        ).values(revoked_at=now()).execution_options(synchronize_session=False))
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise errors.unavailable() from None


class DatabaseParentalVerifier:
    """Bound to one request. Locks the session grant until the caller commits the
    change, so a concurrent revocation waits for it and is never lost."""

    def __init__(self, db: Session, owner: FamilyOwner, authority: SessionAuthority, now: Clock = utcnow):
        self.db, self.owner, self.authority, self.now = db, owner, authority, now

    def require_verified(self, subject: str, session_id: UUID | None, action: ParentalAction) -> None:
        if subject != self.owner.subject or session_id is None or session_id != self.owner.session_id:
            raise errors.verification_required()
        subject_id = UUID(subject)
        try:
            grant = self.db.scalar(select(ParentalGrant).where(
                ParentalGrant.account_id == self.owner.account_id, ParentalGrant.session_id == session_id,
                ParentalGrant.revoked_at.is_(None),
            ).order_by(ParentalGrant.issued_at.desc()).limit(1).with_for_update())
            if grant is None:
                raise errors.verification_required()
            live = self.authority.is_live(self.db, subject_id, session_id)
        except HTTPException:
            self.db.rollback()
            raise
        except SQLAlchemyError:
            self.db.rollback()
            raise errors.unavailable() from None
        verified = VerifiedParentalSession(account_id=self.owner.account_id, subject=subject_id, session_id=session_id,
                                           live=live, revocation_version=0)
        stored = StoredParentalGrant(
            account_id=grant.account_id, subject=grant.subject, session_id=grant.session_id,
            issued_at=as_utc(grant.issued_at), expires_at=as_utc(grant.expires_at),
            password_verified_at=as_utc(grant.password_verified_at),
            scopes=frozenset(grant.scopes if isinstance(grant.scopes, list) else ()),
            revocation_version=0, revoked=grant.revoked_at is not None,
        )
        try:
            require_parental_grant(verified, stored, action, now=self.now())
        except HTTPException:
            self.db.rollback()
            raise
