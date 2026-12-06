"""B1 transport probes: no identity, user input echo, session, database or Auth."""
from fastapi import APIRouter, HTTPException, Request, Response
from app.core.config import get_settings

router = APIRouter(prefix='/api/v1/transport',tags=['transport'])
NO_STORE = {'Cache-Control':'private, no-store','CDN-Cache-Control':'no-store','Vercel-CDN-Cache-Control':'no-store','Pragma':'no-cache','Expires':'0'}


@router.get('/health')
def health(response: Response):
    response.headers.update(NO_STORE)
    return {'service':'jardim-de-papel-api','status':'ok'}


def diagnostic_access(request: Request):
    settings = get_settings()
    if not settings.transport_diagnostics_enabled:
        raise HTTPException(404,detail='Não encontrado',headers=NO_STORE)
    if request.headers.get('origin') not in settings.cors_origins:
        raise HTTPException(403,detail='Origem não autorizada',headers=NO_STORE)
    return settings.transport_diagnostics_insecure_local and request.url.hostname in ('127.0.0.1','localhost','::1')


@router.post('/cookies',include_in_schema=False)
def set_disposable_cookies(request: Request,response: Response):
    local = diagnostic_access(request)
    response.headers.update(NO_STORE)
    for name,value in [('jdp-transport-a','probe-a'),('jdp-transport-b','probe-b')]:
        response.set_cookie(name,value,max_age=60,path='/',httponly=True,secure=not local,samesite='lax')
    return {'service':'jardim-de-papel-api','status':'ok'}


@router.delete('/cookies',include_in_schema=False)
def expire_disposable_cookies(request: Request,response: Response):
    local = diagnostic_access(request)
    response.headers.update(NO_STORE)
    for name in ('jdp-transport-a','jdp-transport-b'):
        response.delete_cookie(name,path='/',httponly=True,secure=not local,samesite='lax')
    return {'service':'jardim-de-papel-api','status':'ok'}
