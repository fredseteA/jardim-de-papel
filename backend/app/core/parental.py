"""Fail-closed boundary. No password handling or home-grown proof tokens.

A verifier may only be supplied by trusted server dependency wiring. The real
one is app.modules.parental.service.DatabaseParentalVerifier (FAM-02); see
docs/family-parental-authorization.md.
"""
from typing import Literal, Protocol
from uuid import UUID
from fastapi import HTTPException

ParentalAction = Literal['profiles:create', 'profiles:update', 'profiles:archive', 'profiles:restore']


class ParentalVerifier(Protocol):
    def require_verified(self, subject: str, session_id: UUID | None, action: ParentalAction) -> None: ...


class BlockedParentalVerifier:
    def require_verified(self, subject: str, session_id: UUID | None, action: ParentalAction) -> None:
        raise HTTPException(403, detail={'code': 'parental_verification_required', 'message': 'A verificação do responsável ainda não está disponível para esta operação.'})


BLOCKED_PARENTAL_VERIFIER = BlockedParentalVerifier()
