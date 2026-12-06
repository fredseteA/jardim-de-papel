"""Server-side proof of the guardian's current password through Supabase Auth.

The e-mail comes from the Admin API by the verified subject, never from the
request. The ephemeral proof session is closed immediately. The password and
tokens are never logged, stored or included in errors.
"""
from typing import Protocol
from uuid import UUID
import httpx
from fastapi import HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from app.core.auth import trusted_supabase_base, verify_access_token
from app.core.config import get_settings


class AuthorityUnavailable(Exception):
    """Auth could not give a trustworthy answer. Never treated as success or failure."""


class PasswordProver(Protocol):
    def verify_password(self, subject: UUID, password: str) -> bool: ...


REJECTED_CODES = frozenset({'invalid_credentials', 'invalid_grant'})


def _error_code(response: httpx.Response) -> str | None:
    try:
        body = response.json()
    except ValueError:
        return None
    if not isinstance(body, dict):
        return None
    code = body.get('error_code') or body.get('error')
    return code if isinstance(code, str) else None


class SupabasePasswordProver:
    def __init__(self, transport: httpx.BaseTransport | None = None, timeout: float = 5.0):
        self.transport = transport
        self.timeout = timeout

    def _config(self) -> tuple[str, str]:
        settings = get_settings()
        base = trusted_supabase_base(settings)
        key = settings.supabase_service_role_key.get_secret_value() if settings.supabase_service_role_key else ''
        if base is None or not key:
            raise AuthorityUnavailable()
        return base, key

    def verify_password(self, subject: UUID, password: str) -> bool:
        base, key = self._config()
        try:
            with httpx.Client(transport=self.transport, timeout=self.timeout, follow_redirects=False) as client:
                found = client.get(f'{base}/auth/v1/admin/users/{subject}', headers={'apikey': key, 'Authorization': f'Bearer {key}'})
                email = found.json().get('email') if found.status_code == 200 else None
                if not isinstance(email, str) or '@' not in email:
                    raise AuthorityUnavailable()
                proof = client.post(f'{base}/auth/v1/token', params={'grant_type': 'password'},
                                    json={'email': email, 'password': password}, headers={'apikey': key})
                if proof.status_code in (400, 401) and _error_code(proof) in REJECTED_CODES:
                    return False
                if proof.status_code != 200:
                    raise AuthorityUnavailable()
                token = proof.json().get('access_token')
                if not isinstance(token, str) or not token:
                    raise AuthorityUnavailable()
                try:
                    return self._accept(token, subject)
                finally:
                    # Always close the proof session, even if its token is unexpected.
                    closed = client.post(f'{base}/auth/v1/logout', params={'scope': 'local'},
                                         headers={'apikey': key, 'Authorization': f'Bearer {token}'})
                    if closed.status_code not in (200, 204):
                        raise AuthorityUnavailable()
        except (httpx.HTTPError, ValueError, AttributeError):
            raise AuthorityUnavailable() from None

    @staticmethod
    def _accept(token: str, subject: UUID) -> bool:
        try:
            claims = verify_access_token(HTTPAuthorizationCredentials(scheme='Bearer', credentials=token))
        except HTTPException:
            raise AuthorityUnavailable() from None
        methods = claims.get('amr') if isinstance(claims.get('amr'), list) else []
        if claims.get('sub') != str(subject) or not any(isinstance(item, dict) and item.get('method') == 'password' for item in methods):
            # Correct password, but a token we cannot trust: an authority problem, never a grant.
            raise AuthorityUnavailable()
        return True
