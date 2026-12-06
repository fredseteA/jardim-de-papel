"""Shared Supabase JWT identity verification."""
from functools import lru_cache
from uuid import UUID
from urllib.parse import urlparse

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient

from app.core.config import LOCAL_HOSTS, get_settings

bearer = HTTPBearer(auto_error=False)


def unauthorized():
    return HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Credenciais inválidas ou expiradas', headers={'WWW-Authenticate': 'Bearer'})


@lru_cache(maxsize=4)
def jwks_client(url: str):
    return PyJWKClient(url, cache_jwk_set=True, lifespan=300, timeout=5)


def trusted_supabase_base(settings) -> str | None:
    """Base URL of Supabase Auth, or None when it is not safe to contact."""
    base = (settings.supabase_url or '').rstrip('/')
    parsed = urlparse(base)
    # HTTP exige as duas condições: APP_ENV=local e host local. Caso contrário, só HTTPS.
    allowed = parsed.scheme == 'https' or (parsed.scheme == 'http' and getattr(settings, 'app_env', None) == 'local' and parsed.hostname in LOCAL_HOSTS)
    if not allowed or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path:
        return None
    return base


def verify_access_token(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> dict:
    if credentials is None or credentials.scheme.lower() != 'bearer':
        raise unauthorized()
    settings = get_settings()
    base = trusted_supabase_base(settings)
    if base is None:
        raise HTTPException(status_code=503, detail='Autenticação indisponível')
    issuer = f'{base}/auth/v1'
    try:
        header = jwt.get_unverified_header(credentials.credentials)
        algorithm = header.get('alg')
        if algorithm == 'HS256' and settings.supabase_jwt_secret:
            key = settings.supabase_jwt_secret.get_secret_value()
            if len(key.encode()) < 32:
                raise ValueError('Invalid signing key')
        elif algorithm in ('ES256', 'RS256') and isinstance(header.get('kid'), str):
            key = jwks_client(f'{issuer}/.well-known/jwks.json').get_signing_key_from_jwt(credentials.credentials).key
        else:
            raise unauthorized()
        claims = jwt.decode(credentials.credentials, key, algorithms=[algorithm], issuer=issuer, audience=settings.supabase_jwt_audience, options={'require': ['exp', 'iat', 'sub', 'iss', 'aud']})
        UUID(claims['sub'])
        return claims
    except HTTPException:
        raise
    except (jwt.PyJWKClientConnectionError, TimeoutError):
        raise HTTPException(status_code=503, detail='Autenticação temporariamente indisponível') from None
    except (jwt.PyJWTError, ValueError, TypeError, KeyError):
        raise unauthorized() from None

