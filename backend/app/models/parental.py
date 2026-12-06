"""Server-held parental confirmation records. No password, hash or token is stored."""
from __future__ import annotations
import uuid
from datetime import datetime
from typing import Any
from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, JSON, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column
from app.models.content import Base

SCOPES_JSON = JSON().with_variant(JSONB(), 'postgresql')


class ParentalChallenge(Base):
    """Single-use, short-lived request to prove the guardian's current password."""
    __tablename__ = 'parental_challenges'
    __table_args__ = (
        CheckConstraint('expires_at > created_at', name='ck_parental_challenges_expiry'),
        CheckConstraint("jsonb_typeof(scopes) = 'array'", name='ck_parental_challenges_scopes_array').ddl_if(dialect='postgresql'),
        # Failure window lookups for the per-account attempt limit.
        Index('ix_parental_challenges_account_consumed', 'account_id', 'consumed_at'),
    )
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    subject: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    session_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    scopes: Mapped[list[Any]] = mapped_column(SCOPES_JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # NULL while unused or when the authority was unavailable; only False counts as a failure.
    succeeded: Mapped[bool | None] = mapped_column(Boolean, nullable=True)


class ParentalGrant(Base):
    """Bound to one Supabase session (the JWT session_id); no bearer token of its own."""
    __tablename__ = 'parental_grants'
    __table_args__ = (
        CheckConstraint('password_verified_at <= issued_at AND issued_at < expires_at', name='ck_parental_grants_order'),
        CheckConstraint("expires_at <= password_verified_at + interval '5 minutes'", name='ck_parental_grants_max_age').ddl_if(dialect='postgresql'),
        CheckConstraint("jsonb_typeof(scopes) = 'array'", name='ck_parental_grants_scopes_array').ddl_if(dialect='postgresql'),
        Index('ix_parental_grants_session', 'account_id', 'session_id', 'revoked_at'),
    )
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), nullable=False)
    subject: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    session_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    scopes: Mapped[list[Any]] = mapped_column(SCOPES_JSON, nullable=False)
    password_verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
