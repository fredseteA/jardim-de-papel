from fastapi import HTTPException

FAILURE_WINDOW_MINUTES = 15


def verification_required() -> HTTPException:
    return HTTPException(403, detail={
        'code': 'parental_verification_required',
        'message': 'Confirme novamente a identidade do responsável para continuar.',
    })


def unavailable() -> HTTPException:
    # Fail closed: never grant when the authority cannot be consulted.
    return HTTPException(503, detail={
        'code': 'parental_verification_unavailable',
        'message': 'Não foi possível confirmar agora. Tente novamente em instantes.',
    })


def challenge_invalid() -> HTTPException:
    return HTTPException(403, detail={
        'code': 'parental_challenge_invalid',
        'message': 'A confirmação expirou ou já foi usada. Tente novamente.',
    })


def password_rejected() -> HTTPException:
    return HTTPException(403, detail={
        'code': 'parental_password_invalid',
        'message': 'Não foi possível confirmar. Verifique a senha e tente novamente.',
    })


def too_many_attempts() -> HTTPException:
    return HTTPException(429, headers={'Retry-After': str(FAILURE_WINDOW_MINUTES * 60)}, detail={
        'code': 'parental_attempts_exceeded',
        'message': 'Muitas tentativas. Aguarde alguns minutos antes de tentar de novo.',
    })


def session_ended() -> HTTPException:
    return HTTPException(401, detail='Credenciais inválidas ou expiradas', headers={'WWW-Authenticate': 'Bearer'})
